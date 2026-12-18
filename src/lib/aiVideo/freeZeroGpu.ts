import { Client } from "@gradio/client";
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { toBlobURL } from "@ffmpeg/util";

const SPACE_ID = "multimodalart/self-forcing";
const SPACE_ORIGIN = "https://multimodalart-self-forcing.hf.space";
const CLIP_SECONDS = 9.6;
const MAX_SCENES = 3;

export interface FreeVideoScene {
  prompt: string;
}

export interface FreeVideoProgress {
  sceneIndex: number;
  totalScenes: number;
  percent: number;
  message: string;
}

export interface FreeVideoResult {
  blob: Blob;
  durationSec: number;
  filename: string;
}

type GradioFile = {
  url?: string;
  path?: string;
  orig_name?: string;
};

let ffmpegPromise: Promise<FFmpeg> | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractFile(value: unknown): GradioFile | null {
  if (typeof value === "string" && /\.(ts|mp4)(?:$|[?#])/i.test(value)) return /^https?:\/\//i.test(value) || value.includes("file=") ? { url: value } : { path: value };
  if (!isRecord(value)) return null;
  const nested = isRecord(value.video) ? value.video : value;
  const url = typeof nested.url === "string" ? nested.url : undefined;
  const path = typeof nested.path === "string" ? nested.path : undefined;
  if (!url && !path) return null;
  const candidate = url ?? path ?? "";
  if (!/\.(ts|mp4)(?:$|[?#])/i.test(candidate) && !candidate.includes("file=")) return null;
  return { url, path, orig_name: typeof nested.orig_name === "string" ? nested.orig_name : undefined };
}

function resolveFileUrl(file: GradioFile): string {
  if (file.url) return new URL(file.url, SPACE_ORIGIN).toString();
  if (file.path) return `${SPACE_ORIGIN}/gradio_api/file=${file.path.split("/").map(encodeURIComponent).join("/")}`;
  throw new Error("Hugging Face heeft een videofragment zonder downloadlocatie teruggegeven.");
}

async function getFFmpeg(): Promise<FFmpeg> {
  if (!ffmpegPromise) {
    ffmpegPromise = (async () => {
      const ffmpeg = new FFmpeg();
      const base = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd";
      const [coreURL, wasmURL] = await Promise.all([
        toBlobURL(`${base}/ffmpeg-core.js`, "text/javascript"),
        toBlobURL(`${base}/ffmpeg-core.wasm`, "application/wasm"),
      ]);
      await ffmpeg.load({ coreURL, wasmURL });
      return ffmpeg;
    })().catch((error) => {
      ffmpegPromise = null;
      throw error;
    });
  }
  return ffmpegPromise;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Generatie geannuleerd.", "AbortError");
}

/**
 * Uses the public Hugging Face ZeroGPU Self-Forcing Space for text-to-video.
 * One scene produces one approximately 9.6-second silent clip. The model
 * streams MPEG-TS chunks; FFmpeg.wasm joins and exports them as a single MP4.
 */
export async function generateFreeZeroGpuVideo(options: {
  scenes: FreeVideoScene[];
  aspectRatio: "9:16" | "16:9";
  token?: string;
  signal?: AbortSignal;
  onProgress?: (progress: FreeVideoProgress) => void;
}): Promise<FreeVideoResult> {
  const { scenes, aspectRatio, token, signal, onProgress } = options;
  if (scenes.length < 1 || scenes.length > MAX_SCENES) {
    throw new Error("De gratis engine ondersteunt één tot drie scènes per video.");
  }
  if (!token && scenes.length > 1) {
    throw new Error("Voor meerdere scènes is een gratis Hugging Face read-token nodig. Zonder token is de anonieme GPU-quota kleiner.");
  }

  throwIfAborted(signal);
  onProgress?.({ sceneIndex: 0, totalScenes: scenes.length, percent: 2, message: "Verbinden met de gratis Hugging Face-videomotor..." });

  const client = await Client.connect(SPACE_ID, {
    ...(token ? { token } : {}),
    events: ["data", "status"],
  });
  const chunks: Uint8Array[] = [];
  let downloadedBytes = 0;

  for (let sceneIndex = 0; sceneIndex < scenes.length; sceneIndex += 1) {
    throwIfAborted(signal);
    const prompt = scenes[sceneIndex].prompt.trim();
    if (!prompt) throw new Error(`Scène ${sceneIndex + 1} heeft nog geen beschrijving.`);

    onProgress?.({
      sceneIndex,
      totalScenes: scenes.length,
      percent: 5 + (sceneIndex / scenes.length) * 70,
      message: `Scène ${sceneIndex + 1}/${scenes.length}: wachten op de gedeelde GPU...`,
    });

    const job = client.submit("/video_generation_handler_streaming", [prompt, -1, 15]);
    const beforeScene = chunks.length;
    const cancelJob = () => job.cancel();
    signal?.addEventListener("abort", cancelJob, { once: true });

    try {
      for await (const event of job) {
        throwIfAborted(signal);
        const eventType = (event as unknown as { type?: string }).type;

        if (eventType === "error") {
          const failure = event as unknown as { error?: unknown; message?: string };
          throw new Error(typeof failure.message === "string" ? failure.message : String(failure.error ?? "De Hugging Face-videomotor gaf een fout terug."));
        }

        if (eventType === "status") {
          const status = event as unknown as { stage?: string; position?: number; eta?: number; message?: string };
          if (status.stage === "error" || status.stage === "failed") {
            throw new Error(status.message || "De Hugging Face-videomotor heeft de scène afgebroken.");
          }
          const detail = status.stage === "pending"
            ? `Scène ${sceneIndex + 1}/${scenes.length}: in de GPU-wachtrij...`
            : status.stage === "generating"
              ? `Scène ${sceneIndex + 1}/${scenes.length}: video wordt gegenereerd...`
              : `Scène ${sceneIndex + 1}/${scenes.length}: ${status.stage ?? "verwerken"}...`;
          onProgress?.({
            sceneIndex,
            totalScenes: scenes.length,
            percent: 8 + ((sceneIndex + 0.15) / scenes.length) * 70,
            message: status.eta ? `${detail} Geschatte wachttijd: ${Math.ceil(status.eta)} sec.` : detail,
          });
          continue;
        }

        if (eventType !== "data") continue;
        const data = (event as unknown as { data?: unknown[] }).data;
        const file = Array.isArray(data) ? extractFile(data[0]) : null;
        if (!file) continue;

        const response = await fetch(resolveFileUrl(file), {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          signal,
        });
        if (!response.ok) {
          throw new Error(`Een videofragment kon niet worden opgehaald (HTTP ${response.status}).`);
        }
        const buffer = await response.arrayBuffer();
        downloadedBytes += buffer.byteLength;
        if (downloadedBytes > 250 * 1024 * 1024) {
          throw new Error("De gegenereerde videodata is groter dan 250 MB; de export is afgebroken om browsergeheugen te beschermen.");
        }
        chunks.push(new Uint8Array(buffer));
        onProgress?.({
          sceneIndex,
          totalScenes: scenes.length,
          percent: Math.min(82, 10 + ((sceneIndex + chunks.length / (scenes.length * 7)) / scenes.length) * 70),
          message: `Scène ${sceneIndex + 1}/${scenes.length}: videofragment ontvangen (${chunks.length} totaal)...`,
        });
      }
    } catch (error) {
      if (signal?.aborted) job.cancel();
      throw error;
    } finally {
      signal?.removeEventListener("abort", cancelJob);
    }

    if (chunks.length === beforeScene) {
      throw new Error(`De videomotor heeft voor scène ${sceneIndex + 1} geen videofragment teruggegeven. Probeer het later opnieuw; de gratis GPU kan bezet zijn.`);
    }
  }

  throwIfAborted(signal);
  onProgress?.({ sceneIndex: scenes.length, totalScenes: scenes.length, percent: 86, message: "Scènes samenvoegen en MP4 maken..." });

  const ffmpeg = await getFFmpeg();
  const names: string[] = [];
  try {
    for (let index = 0; index < chunks.length; index += 1) {
      throwIfAborted(signal);
      const name = `segment-${String(index).padStart(3, "0")}.ts`;
      names.push(name);
      await ffmpeg.writeFile(name, chunks[index]);
    }
    await ffmpeg.writeFile("concat.txt", names.map((name) => `file '${name}'`).join("\n"));
    const dimensions = aspectRatio === "9:16"
      ? { width: 480, height: 832 }
      : { width: 832, height: 480 };
    const filter = `scale=${dimensions.width}:${dimensions.height}:force_original_aspect_ratio=increase,crop=${dimensions.width}:${dimensions.height}`;
    const exitCode = await ffmpeg.exec([
      "-f", "concat", "-safe", "0", "-i", "concat.txt",
      "-vf", filter,
      "-c:v", "libx264", "-preset", "ultrafast", "-crf", "25",
      "-r", "15", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
      "-an", "touchline-output.mp4",
    ]);
    if (exitCode !== 0) throw new Error("FFmpeg kon de videofragmenten niet samenvoegen tot een MP4.");
    const output = await ffmpeg.readFile("touchline-output.mp4");
    if (!(output instanceof Uint8Array) || output.byteLength < 1024) {
      throw new Error("De MP4-export is leeg of ongeldig.");
    }
    const ownedBuffer = new ArrayBuffer(output.byteLength);
    new Uint8Array(ownedBuffer).set(output);
    const blob = new Blob([ownedBuffer], { type: "video/mp4" });
    onProgress?.({ sceneIndex: scenes.length, totalScenes: scenes.length, percent: 100, message: "MP4 klaar." });
    return {
      blob,
      durationSec: Math.round(scenes.length * CLIP_SECONDS * 10) / 10,
      filename: `touchline-ai-video-${Date.now()}.mp4`,
    };
  } finally {
    for (const name of [...names, "concat.txt", "touchline-output.mp4"]) {
      try { await ffmpeg.deleteFile(name); } catch { /* temporary file may not exist */ }
    }
  }
}
