"""
Touchline AI Video worker for a manually-started Google Colab GPU session.

Model: Wan 2.1 T2V 1.3B (text-to-video only).
This is an ephemeral single-process worker: jobs and files are lost when the
Colab runtime stops. Do not expose it without a strong shared token.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import shutil
import subprocess
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

import torch
from diffusers import WanPipeline
from diffusers.utils import export_to_video
from fastapi import FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

CONTRACT_VERSION = 1
MODEL_ID = "wan2.1-t2v-1.3b"
MODEL_REPO = "Wan-AI/Wan2.1-T2V-1.3B-Diffusers"
MAX_CLIP_SECONDS = 5
ROOT = Path(os.environ.get("AI_VIDEO_WORK_DIR", "/content/touchline-ai-video"))
ROOT.mkdir(parents=True, exist_ok=True)
TOKEN = os.environ.get("AI_VIDEO_WORKER_TOKEN", "")
if len(TOKEN) < 32:
    raise RuntimeError("AI_VIDEO_WORKER_TOKEN must contain at least 32 characters.")

app = FastAPI(title="Touchline AI Video Worker", docs_url=None, redoc_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET"],
    allow_headers=["*"],
)
lock = threading.RLock()
executor = ThreadPoolExecutor(max_workers=1)
jobs: dict[str, dict[str, Any]] = {}
idempotency: dict[tuple[str, str], str] = {}
pipeline: WanPipeline | None = None

def now() -> str:
    return datetime.now(timezone.utc).isoformat()

def public_base() -> str:
    value = os.environ.get("AI_VIDEO_PUBLIC_URL", "").rstrip("/")
    if not value.startswith("https://"):
        raise RuntimeError("AI_VIDEO_PUBLIC_URL must be the HTTPS Cloudflare tunnel URL.")
    return value

def public_job(job: dict[str, Any]) -> dict[str, Any]:
    fields = ("contractVersion", "id", "status", "progressPercent",
              "statusMessage", "createdAt", "updatedAt")
    result = {key: job[key] for key in fields}
    if job.get("output"):
        result["output"] = job["output"]
    if job.get("error"):
        result["error"] = job["error"]
    return result

def require_worker(authorization: str | None) -> None:
    if not authorization or not hmac.compare_digest(
        authorization.removeprefix("Bearer ").strip(), TOKEN
    ) or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Invalid worker token")

def get_pipeline() -> WanPipeline:
    global pipeline
    if pipeline is None:
        dtype = torch.float16 if torch.cuda.is_available() else torch.float32
        loaded = WanPipeline.from_pretrained(MODEL_REPO, torch_dtype=dtype)
        if torch.cuda.is_available():
            loaded.enable_model_cpu_offload()
        else:
            raise RuntimeError("No CUDA GPU found. Start a Colab GPU runtime.")
        pipeline = loaded
    return pipeline

def run_command(args: list[str]) -> None:
    completed = subprocess.run(args, capture_output=True, text=True)
    if completed.returncode:
        raise RuntimeError((completed.stderr or completed.stdout)[-2500:])

def normalize_clip(source: Path, target: Path, duration: float, width: int, height: int) -> None:
    run_command([
        "ffmpeg", "-y", "-i", str(source), "-t", str(duration),
        "-vf", f"scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},fps=24,format=yuv420p",
        "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
        "-movflags", "+faststart", str(target),
    ])

def dimensions(ratio: str) -> tuple[int, int]:
    if ratio == "9:16":
        return 480, 832
    if ratio == "16:9":
        return 832, 480
    raise ValueError("This worker currently supports 9:16 and 16:9 only.")

def render(job_id: str) -> None:
    with lock:
        job = jobs[job_id]
        job["status"] = "running"
        job["statusMessage"] = "Wan 2.1 wordt geladen en de scènes worden gegenereerd."
        job["progressPercent"] = 1
        job["updatedAt"] = now()
    try:
        request = job["request"]
        if request.get("characters"):
            raise ValueError("Deze gratis worker ondersteunt momenteel geen referentiepersonages; verwijder de personages uit het project.")
        if request["modelId"] != MODEL_ID:
            raise ValueError("Onbekend model voor deze worker.")
        width, height = dimensions(request["aspectRatio"])
        scenes = request["scenes"]
        if not scenes or len(scenes) > 60:
            raise ValueError("Ongeldig aantal scènes.")
        for scene in scenes:
            duration = float(scene["endSec"]) - float(scene["startSec"])
            if duration <= 0 or duration > MAX_CLIP_SECONDS:
                raise ValueError(f"Elke scène moet maximaal {MAX_CLIP_SECONDS} seconden duren.")
        pipe = get_pipeline()
        work = ROOT / job_id
        work.mkdir(parents=True, exist_ok=True)
        normalized: list[Path] = []
        scene_manifest: list[dict[str, Any]] = []
        with lock:
            job["statusMessage"] = "Scènes genereren op de Colab-GPU."
        for index, scene in enumerate(scenes):
            with lock:
                if job.get("cancelRequested"):
                    job["status"] = "cancelled"
                    job["statusMessage"] = "Generatie geannuleerd."
                    job["progressPercent"] = None
                    job["updatedAt"] = now()
                    return
            duration = float(scene["endSec"]) - float(scene["startSec"])
            prompt_parts = [
                request["prompt"], scene.get("action", ""),
                "Camera: " + scene.get("camera", ""),
                "Location: " + scene.get("location", ""),
                "Dialogue: " + scene.get("dialogue", ""),
                "Audio direction (visual mood only): " + scene.get("audioNotes", ""),
                "Cinematic, coherent motion, detailed composition.",
            ]
            prompt = " ".join(part.strip() for part in prompt_parts if part.strip())[:4000]
            generator = torch.Generator(device="cuda").manual_seed(4200 + index)
            frames = pipe(
                prompt=prompt,
                height=height,
                width=width,
                num_frames=81,
                num_inference_steps=20,
                guidance_scale=5.0,
                generator=generator,
            ).frames[0]
            raw = work / f"scene-{index:03d}-raw.mp4"
            cooked = work / f"scene-{index:03d}.mp4"
            export_to_video(frames, str(raw), fps=16)
            normalize_clip(raw, cooked, duration, width, height)
            normalized.append(cooked)
            scene_manifest.append({"sceneId": scene.get("id"), "startSec": scene.get("startSec"), "endSec": scene.get("endSec"), "prompt": prompt, "clipFile": cooked.name})
            del frames
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
            with lock:
                job["status"] = "running"
                job["progressPercent"] = min(90, int((index + 1) / len(scenes) * 90))
                job["statusMessage"] = f"Scène {index + 1} van {len(scenes)} gegenereerd."
                job["updatedAt"] = now()

        with lock:
            job["status"] = "assembling"
            job["progressPercent"] = 93
            job["statusMessage"] = "Scènes samenvoegen en MP4 controleren."
            job["updatedAt"] = now()
        concat_file = work / "concat.txt"
        concat_file.write_text("".join(f"file '{p.as_posix()}'\n" for p in normalized))
        output = work / "touchline-ai-video.mp4"
        run_command(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i",
                     str(concat_file), "-c", "copy", "-movflags", "+faststart", str(output)])
        run_command(["ffmpeg", "-v", "error", "-i", str(output), "-f", "null", "-"])
        probe = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-show_entries", "stream=width,height", "-of", "json", str(output)],
            capture_output=True, text=True, check=True,
        )
        meta = json.loads(probe.stdout)
        actual_duration = float(meta["format"]["duration"])
        video_stream = next(s for s in meta["streams"] if "width" in s)
        if abs(actual_duration - float(request["durationSec"])) > max(1.0, len(scenes) * 0.15):
            raise RuntimeError("De gerenderde videoduur wijkt te veel af van de tijdlijn.")
        if output.stat().st_size < 100_000:
            raise RuntimeError("De MP4 is te klein om als geldige video te accepteren.")
        digest = hashlib.sha256(output.read_bytes()).hexdigest()
        manifest = {"contractVersion": CONTRACT_VERSION, "modelId": MODEL_ID, "modelRepo": MODEL_REPO, "resolution": request["resolution"], "aspectRatio": request["aspectRatio"], "fps": 24, "codec": "h264", "requestedDurationSec": request["durationSec"], "measuredDurationSec": round(actual_duration, 2), "width": int(video_stream["width"]), "height": int(video_stream["height"]), "scenes": scene_manifest, "outputFile": output.name, "outputSha256": digest, "validatedAt": now()}
        (work / "manifest.json").write_text(json.dumps(manifest, indent=2))
        expires = int(time.time()) + 6 * 60 * 60
        signature = hmac.new(TOKEN.encode(), f"{job_id}:{expires}".encode(), hashlib.sha256).hexdigest()
        url = f"{public_base()}/v1/output/{job_id}?{urlencode({'exp': expires, 'sig': signature})}"
        with lock:
            job["status"] = "completed"
            job["progressPercent"] = 100
            job["statusMessage"] = "MP4 gegenereerd en gecontroleerd."
            job["output"] = {
                "downloadUrl": url,
                "filename": f"touchline-{job_id}.mp4",
                "mimeType": "video/mp4",
                "durationSec": round(actual_duration, 2),
                "width": int(video_stream["width"]),
                "height": int(video_stream["height"]),
                "sha256": digest,
                "suggestedTitle": request["prompt"][:100],
            }
            job["outputPath"] = str(output)
            job["updatedAt"] = now()
    except Exception as exc:
        with lock:
            job["status"] = "failed"
            job["progressPercent"] = None
            job["statusMessage"] = "De generatie is mislukt."
            job["error"] = {
                "code": "GENERATION_FAILED",
                "message": str(exc)[:450],
                "retryable": True,
            }
            job["updatedAt"] = now()

@app.get("/v1/capabilities")
def capabilities(authorization: str | None = Header(default=None)):
    require_worker(authorization)
    return {"models": [{
        "modelId": MODEL_ID,
        "displayName": "Wan 2.1 T2V 1.3B · Colab GPU",
        "supportsVideo": True,
        "supportsReferenceImages": False,
        "supportsMultipleReferenceImages": False,
        "supportedAspectRatios": ["9:16", "16:9"],
        "supportedResolutions": ["480p"],
        "maxSingleClipDurationSec": MAX_CLIP_SECONDS,
        "maxReferenceImagesPerCharacter": 0,
        "metadataVersion": "wan21-colab-1.0",
    }]}

@app.post("/v1/jobs")
def create_job(payload: dict[str, Any], authorization: str | None = Header(default=None),
               idempotency_key: str | None = Header(default=None),
               x_authenticated_user: str | None = Header(default=None)):
    require_worker(authorization)
    if not x_authenticated_user or len(x_authenticated_user) > 128:
        raise HTTPException(400, "Missing owner")
    if not idempotency_key or not re.fullmatch(r"[A-Za-z0-9._:-]{16,128}", idempotency_key):
        raise HTTPException(400, "Invalid idempotency key")
    request = payload.get("request")
    if not isinstance(request, dict) or request.get("contractVersion") != CONTRACT_VERSION:
        raise HTTPException(400, "Invalid request")
    if request.get("characters"):
        raise HTTPException(422, "Reference characters are not supported by this worker.")
    if request.get("modelId") != MODEL_ID or request.get("resolution") != "480p":
        raise HTTPException(422, "Unsupported model or resolution")
    if request.get("aspectRatio") not in ("9:16", "16:9"):
        raise HTTPException(422, "Unsupported aspect ratio")
    scenes = request.get("scenes")
    if not isinstance(scenes, list) or not scenes or len(scenes) > 60:
        raise HTTPException(422, "Invalid scene list")
    if any((float(s.get("endSec", 0)) - float(s.get("startSec", 0))) > MAX_CLIP_SECONDS for s in scenes):
        raise HTTPException(422, "Split every scene into clips of five seconds or less.")
    key = (x_authenticated_user, idempotency_key)
    with lock:
        existing = idempotency.get(key)
        if existing:
            return JSONResponse(public_job(jobs[existing]), status_code=202)
        if sum(1 for j in jobs.values() if j["status"] in ("queued", "running", "assembling")) >= 1:
            raise HTTPException(429, "The Colab GPU is busy. Wait for the current job.")
        job_id = uuid.uuid4().hex
        stamp = now()
        job = {
            "contractVersion": CONTRACT_VERSION, "id": job_id, "owner": x_authenticated_user,
            "request": request, "status": "queued", "progressPercent": 0,
            "statusMessage": "Wachtrij: wacht op de Colab-GPU.",
            "createdAt": stamp, "updatedAt": stamp,
        }
        jobs[job_id] = job
        idempotency[key] = job_id
        executor.submit(render, job_id)
        return JSONResponse(public_job(job), status_code=202)

@app.get("/v1/jobs/{job_id}")
def get_job(job_id: str, authorization: str | None = Header(default=None),
            x_authenticated_user: str | None = Header(default=None)):
    require_worker(authorization)
    with lock:
        job = jobs.get(job_id)
        if not job or job["owner"] != x_authenticated_user:
            raise HTTPException(404, "Job not found")
        return public_job(job)

@app.delete("/v1/jobs/{job_id}")
def cancel_job(job_id: str, authorization: str | None = Header(default=None),
               x_authenticated_user: str | None = Header(default=None)):
    require_worker(authorization)
    with lock:
        job = jobs.get(job_id)
        if not job or job["owner"] != x_authenticated_user:
            raise HTTPException(404, "Job not found")
        if job["status"] in ("completed", "failed", "cancelled"):
            return {"cancelled": False}
        job["cancelRequested"] = True
        job["updatedAt"] = now()
        return {"cancelled": True}

@app.get("/v1/output/{job_id}")
def download_output(job_id: str, exp: int = Query(...), sig: str = Query(...)):
    expected = hmac.new(TOKEN.encode(), f"{job_id}:{exp}".encode(), hashlib.sha256).hexdigest()
    if exp < int(time.time()) or not hmac.compare_digest(sig, expected):
        raise HTTPException(403, "Download link expired or invalid")
    with lock:
        job = jobs.get(job_id)
        if not job or job["status"] != "completed" or not job.get("outputPath"):
            raise HTTPException(404, "Output not found")
        path = Path(job["outputPath"])
    return FileResponse(path, media_type="video/mp4", filename=f"touchline-{job_id}.mp4")

@app.get("/health")
def health():
    return {"ok": True, "gpu": torch.cuda.is_available(), "model": MODEL_ID}
