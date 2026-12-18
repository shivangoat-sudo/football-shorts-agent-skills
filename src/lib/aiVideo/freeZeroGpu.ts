import { Client } from "@gradio/client";
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { toBlobURL } from "@ffmpeg/util";

const CLIP_SECONDS = 41 / 15;
const MAX_SCENES = 3;

export interface FreeVideoScene { prompt: string; }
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

type GradioFile = { url?: string; path?: string };

let ffmpegPromise: Promise<FFmpeg> | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractFile(value: unknown): GradioFile | null {
  if (typeof value === "string") {
    if (/^https?:\\/\\//i.test(value)) return { url: value };
    return { path: value };
  }
  if (!isRecord(value)) return null;
  const nested = isRecord(value.video) ? value.video : value;
  const url = typeof nested.url === "string" ? nested.url : undefined;
  const path = typeof nested.path === "string" ? nested.path : undefined;
  return url || path ? { url, path } : null;
}

function resolveFileUrl(file: GradioFile, spaceId: string): string {
  if (file.url) return file.url;
  if (file.path) {
    const origin = `https://${spaceId.replace("/", "-").toLowerCase()}.hf.space`;
    return new URL(`gradio_api/file=${file.path.split("/").map(encodeURIComponent).join("/")}`, origin).toString();
  }
  throw new Error("De eigen Touchline Space gaf geen MP4-downloadlocatie terug.");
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
    })().catch((error) => { ffmpegPromise = null; throw error; });
  }
  return ffmpegPromise;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Generatie geannuleerd.", "AbortError");
}

/** Calls the user's own Touchline Space running our Wan2.1 inference code. */
export async function generateFreeZeroGpuVideo(options: {
  scenes: FreeVideoScene[];
  aspectRatio: "9:16" | "16:9";
  spaceId: string;
  token: string;
  signal?: AbortSignal;
  onProgress?: (progress: FreeVideoProgress) => void;
}): Promise<FreeVideoResult> {
  const { scenes, aspectRatio, spaceId, token, signal, onProgress } = options;
  const normalizedSpace = spaceId.trim().replace(/^https?:\\/\\/(huggingface\\.co\\/spaces\\/)?/i, "").replace(/\\/$/, "");
  if (!/^[^/\\s]+\\/[^/\\s]+$/.test(normalizedSpace)) {
    throw new Error("Vul je eigen Space-ID in als gebruikersnaam/touchline-video-engine.");
  }
  if (!token.trim()) throw new Error("Vul je gratis Hugging Face read-token in om je eigen Space te gebruiken.");
  if (scenes.length < 1 || scenes.length > MAX_SCENES) {
    throw new Error("De eerste Touchline-engine ondersteunt één tot drie scènes per video.");
  }

  throwIfAborted(signal);
  onProgress?.({ sceneIndex: 0, totalScenes: scenes.length, percent: 2, message: "Verbinden met jouw eigen Touchline Video Engine..." });
  const client = await Client.connect(normalizedSpace, { token: token.trim() });
  const clips: Uint8Array[] = [];
  let totalBytes = 0;

  for (let sceneIndex = 0; sceneIndex < scenes.length; sceneIndex += 1) {
    throwIfAborted(signal);
    const prompt = scenes[sceneIndex].prompt.trim();
    if (prompt.length < 12) throw new Error(`Scène ${sceneIndex + 1}: beschrijf de scène uitgebreider.`);
    onProgress?.({
      sceneIndex, totalScenes: scenes.length,
      percent: 5 + (sceneIndex / scenes.length) * 70,
      message: `Scène ${sceneIndex + 1}/${scenes.length}: jouw eigen Wan-model genereert de beelden...`,
    });

    const prediction = await client.predict("/generate", [prompt, -1, 8]);
    throwIfAborted(signal);
    const data = (prediction as { data?: unknown[] }).data;
    const file = Array.isArray(data) ? extractFile(data[0]) : null;
    if (!file) throw new Error(`Scène ${sceneIndex + 1}: de eigen Space heeft geen MP4-bestand teruggegeven.`);
    const response = await fetch(resolveFileUrl(file, normalizedSpace), {
      headers: { Authorization: `Bearer ${token.trim()}` },
      signal,
    });
    if (!response.ok) throw new Error(`MP4 van scène ${sceneIndex + 1} kon niet worden opgehaald (HTTP ${response.status}).`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    totalBytes += bytes.byteLength;
    if (totalBytes > 250 * 1024 * 1024) throw new Error("De clips zijn groter dan 250 MB; export afgebroken om browsergeheugen te beschermen.");
    clips.push(bytes);
    onProgress?.({
      sceneIndex, totalScenes: scenes.length,
      percent: 10 + ((sceneIndex + 1) / scenes.length) * 72,
      message: `Scène ${sceneIndex + 1}/${scenes.length} ontvangen.`,
    });
  }

  throwIfAborted(signal);
  onProgress?.({ sceneIndex: scenes.length, totalScenes: scenes.length, percent: 85, message: "Jouw clips samenvoegen tot één MP4..." });
  const ffmpeg = await getFFmpeg();
  const names: string[] = [];
  try {
    for (let index = 0; index < clips.length; index += 1) {
      throwIfAborted(signal);
      const name = `scene-${String(index).padStart(2, "0")}.mp4`;
      names.push(name);
      await ffmpeg.writeFile(name, clips[index]);
    }
    await ffmpeg.writeFile("concat.txt", names.map((name) => `file '${name}'`).join("\\n"));
    const dimensions = aspectRatio === "9:16" ? { width: 480, height: 832 } : { width: 832, height: 480 };
    const filter = `scale=${dimensions.width}:${dimensions.height}:force_original_aspect_ratio=increase,crop=${dimensions.width}:${dimensions.height}`;
    const exitCode = await ffmpeg.exec([
      "-f", "concat", "-safe", "0", "-i", "concat.txt",
      "-vf", filter, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "25",
      "-r", "15", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", "touchline-output.mp4",
    ]);
    if (exitCode !== 0) throw new Error("FFmpeg kon de scènes niet samenvoegen tot een MP4.");
    const output = await ffmpeg.readFile("touchline-output.mp4");
    if (!(output instanceof Uint8Array) || output.byteLength < 1024) throw new Error("De MP4-export is leeg of ongeldig.");
    const buffer = new ArrayBuffer(output.byteLength);
    new Uint8Array(buffer).set(output);
    onProgress?.({ sceneIndex: scenes.length, totalScenes: scenes.length, percent: 100, message: "MP4 klaar in Touchline." });
    return {
      blob: new Blob([buffer], { type: "video/mp4" }),
      durationSec: Math.round(scenes.length * CLIP_SECONDS * 10) / 10,
      filename: `touchline-video-${Date.now()}.mp4`,
    };
  } finally {
    for (const name of [...names, "concat.txt", "touchline-output.mp4"]) {
      try { await ffmpeg.deleteFile(name); } catch { /* temporary file */ }
    }
  }
}
