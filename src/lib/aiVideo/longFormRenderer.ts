import { FFmpeg } from "@ffmpeg/ffmpeg";
import { toBlobURL } from "@ffmpeg/util";
import { createLongVideoPlan, type LongVideoPlan, type LongVideoBeat, type VideoAspect } from "./longFormEngine";

export interface LongVideoRenderProgress {
  percent: number;
  elapsedSec: number;
  totalSec: number;
  message: string;
}

export interface LongVideoRenderResult {
  blob: Blob;
  filename: string;
  durationSec: number;
  width: number;
  height: number;
}

let ffmpegPromise: Promise<FFmpeg> | null = null;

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

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = candidate;
  }
  if (line) lines.push(line);
  return lines;
}

function drawStadium(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, beat: LongVideoBeat, plan: LongVideoPlan) {
  const phaseProgress = (t % 30) / 30;
  const pulse = 0.5 + Math.sin(t * 0.18) * 0.025;
  const zoom = 1; // Truly locked camera: no zoom, pan or angle changes.
  const cx = w / 2;
  const cy = h / 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(zoom, zoom);
  ctx.translate(-cx, -cy);

  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#071326");
  sky.addColorStop(0.52, "#142d3c");
  sky.addColorStop(1, "#071b18");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Stadium tiers and floodlights remain fixed for the entire film.
  ctx.fillStyle = "#142437";
  ctx.beginPath();
  ctx.moveTo(0, h * 0.12); ctx.lineTo(w, h * 0.12); ctx.lineTo(w * 0.94, h * 0.52); ctx.lineTo(w * 0.06, h * 0.52); ctx.closePath(); ctx.fill();
  for (let row = 0; row < 7; row += 1) {
    ctx.strokeStyle = `rgba(147,197,253,${0.045 + row * 0.006})`;
    ctx.lineWidth = Math.max(1, h * 0.002);
    ctx.beginPath();
    ctx.moveTo(w * (0.03 + row * 0.008), h * (0.18 + row * 0.045));
    ctx.lineTo(w * (0.97 - row * 0.008), h * (0.18 + row * 0.045));
    ctx.stroke();
  }
  // A persistent crowd layer adds scale and atmosphere without changing the camera.
  for (let row = 0; row < 5; row += 1) {
    const y = h * (0.205 + row * 0.038);
    for (let seat = 0; seat < 84; seat += 1) {
      const x = w * (0.055 + seat * 0.0107);
      const seed = (seat * 17 + row * 31) % 11;
      ctx.fillStyle = seed < 4 ? "rgba(226,238,248,.42)" : seed < 7 ? "rgba(142,229,189,.34)" : "rgba(210,80,96,.30)";
      ctx.fillRect(x, y + Math.sin(seat * 1.8 + row) * h * 0.002, Math.max(1, w * 0.0015), Math.max(1, h * 0.006));
    }
  }

  for (const x of [w * 0.09, w * 0.91]) {
    const glow = ctx.createRadialGradient(x, h * 0.13, 1, x, h * 0.13, h * 0.2);
    glow.addColorStop(0, `rgba(219,242,255,${0.28 + pulse * 0.12})`);
    glow.addColorStop(1, "rgba(219,242,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(x - h * 0.2, 0, h * 0.4, h * 0.45);
    ctx.fillStyle = "#eaf7ff";
    ctx.fillRect(x - w * 0.012, h * 0.105, w * 0.024, h * 0.008);
  }

  const fieldX = w * 0.09;
  const fieldY = h * 0.42;
  const fieldW = w * 0.82;
  const fieldH = h * 0.52;
  const field = ctx.createLinearGradient(0, fieldY, 0, fieldY + fieldH);
  field.addColorStop(0, "#1c704c");
  field.addColorStop(1, "#0b3e31");
  ctx.fillStyle = field;
  ctx.fillRect(fieldX, fieldY, fieldW, fieldH);
  for (let stripe = 0; stripe < 10; stripe += 1) {
    ctx.fillStyle = stripe % 2 ? "rgba(255,255,255,.025)" : "rgba(0,0,0,.035)";
    ctx.fillRect(fieldX + stripe * fieldW / 10, fieldY, fieldW / 10, fieldH);
  }
  ctx.strokeStyle = "rgba(240,255,247,.72)";
  ctx.lineWidth = Math.max(1.2, h * 0.0025);
  ctx.strokeRect(fieldX, fieldY, fieldW, fieldH);
  ctx.beginPath();
  ctx.moveTo(w / 2, fieldY); ctx.lineTo(w / 2, fieldY + fieldH);
  ctx.stroke();
  ctx.beginPath(); ctx.ellipse(w / 2, fieldY + fieldH / 2, fieldW * 0.105, fieldH * 0.17, 0, 0, Math.PI * 2); ctx.stroke();
  for (const side of [0, 1]) {
    const gx = side ? fieldX + fieldW * 0.83 : fieldX;
    ctx.strokeRect(gx, fieldY + fieldH * 0.27, fieldW * 0.17, fieldH * 0.46);
    ctx.strokeRect(side ? fieldX + fieldW * 0.94 : fieldX, fieldY + fieldH * 0.39, fieldW * 0.06, fieldH * 0.22);
  }

  const positions = [
    [0.19, 0.29], [0.29, 0.23], [0.35, 0.50], [0.28, 0.75], [0.43, 0.36],
    [0.48, 0.65], [0.57, 0.28], [0.63, 0.49], [0.69, 0.72], [0.79, 0.39],
    [0.84, 0.56],
  ];
  positions.forEach(([px, py], i) => {
    const movement = beat.visualPhase === "climax" ? 1.8 : beat.visualPhase === "pressure" ? 1.25 : 1;
    const drift = Math.sin(t * 0.32 * movement + i * 1.7) * 0.012 + Math.cos(t * 0.16 + i) * 0.008;
    const x = fieldX + (px + drift + (beat.visualPhase === "climax" ? phaseProgress * 0.015 : 0)) * fieldW;
    const y = fieldY + py * fieldH + Math.sin(t * 0.42 + i * 2.1) * fieldH * 0.009;
    const scale = 0.72 + py * 0.58;
    const playerH = h * 0.052 * scale;
    const playerW = playerH * 0.48;
    const stride = Math.sin(t * 5.2 + i * 1.9) * playerH * 0.12;
    const shirt = i % 2 ? "#f5f7fb" : "#c83345";
    // Ground shadow, two animated legs, torso, arms and head make players readable at 480p.
    ctx.fillStyle = "rgba(0,0,0,.38)";
    ctx.beginPath(); ctx.ellipse(x, y + playerH * 0.47, playerW * 0.8, playerH * 0.12, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = i % 2 ? "#172033" : "#20283a";
    ctx.lineWidth = Math.max(2, playerH * 0.12);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x - playerW * 0.16, y + playerH * 0.16); ctx.lineTo(x - playerW * 0.22 + stride, y + playerH * 0.43);
    ctx.moveTo(x + playerW * 0.16, y + playerH * 0.16); ctx.lineTo(x + playerW * 0.22 - stride, y + playerH * 0.43);
    ctx.stroke();
    ctx.fillStyle = shirt;
    ctx.beginPath();
    ctx.moveTo(x - playerW * 0.34, y - playerH * 0.13);
    ctx.lineTo(x + playerW * 0.34, y - playerH * 0.13);
    ctx.lineTo(x + playerW * 0.27, y + playerH * 0.20);
    ctx.lineTo(x - playerW * 0.27, y + playerH * 0.20);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = shirt;
    ctx.lineWidth = Math.max(2, playerH * 0.10);
    ctx.beginPath();
    ctx.moveTo(x - playerW * 0.28, y - playerH * 0.07); ctx.lineTo(x - playerW * 0.48, y + playerH * 0.12);
    ctx.moveTo(x + playerW * 0.28, y - playerH * 0.07); ctx.lineTo(x + playerW * 0.48, y + playerH * 0.12);
    ctx.stroke();
    ctx.fillStyle = "#d8a987";
    ctx.beginPath(); ctx.arc(x, y - playerH * 0.29, playerH * 0.13, 0, Math.PI * 2); ctx.fill();
  });
  const ballPhase = t * (beat.visualPhase === "climax" ? 0.42 : 0.21);
  const ballX = fieldX + fieldW * (0.39 + 0.24 * (0.5 + Math.sin(ballPhase) * 0.5));
  const ballY = fieldY + fieldH * (0.5 + Math.sin(t * 0.38) * 0.12);
  // A short, subtle motion trail makes ball movement legible without implying a camera cut.
  for (let trail = 4; trail >= 1; trail -= 1) {
    ctx.fillStyle = `rgba(255,255,255,${0.045 + (4 - trail) * 0.025})`;
    ctx.beginPath(); ctx.arc(ballX - trail * w * 0.004, ballY - trail * h * 0.0015, Math.max(1.5, h * 0.008 - trail), 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = "#ffffff";
  ctx.beginPath(); ctx.arc(ballX, ballY, Math.max(3, h * 0.008), 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "rgba(5,15,20,.75)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.restore();

  // Editorial overlay, deliberately fixed in screen space (no random camera cuts).
  const margin = w * 0.055;
  const headerY = h * 0.075;
  ctx.fillStyle = "rgba(3,10,20,.68)";
  roundedRect(ctx, margin, headerY, w * 0.37, h * 0.09, h * 0.012); ctx.fill();
  ctx.fillStyle = "#8ee5bd";
  ctx.font = `700 ${Math.round(h * 0.022)}px Arial`;
  ctx.fillText("TOUCHLINE  /  MATCH FILM", margin + w * 0.018, headerY + h * 0.035);
  ctx.fillStyle = "#ffffff";
  ctx.font = `600 ${Math.round(h * 0.018)}px Arial`;
  ctx.fillText(`${String(Math.floor(t / 60)).padStart(2, "0")}:${String(Math.floor(t % 60)).padStart(2, "0")}`, margin + w * 0.018, headerY + h * 0.067);

  const cardW = w * 0.76;
  const cardH = h * 0.19;
  const cardX = (w - cardW) / 2;
  const cardY = h * 0.755;
  const introFade = Math.min(1, Math.max(0, (phaseProgress * 30) / 1.4));
  const outroFade = Math.min(1, Math.max(0, ((1 - phaseProgress) * 30) / 1.4));
  const alpha = Math.min(introFade, outroFade);
  ctx.fillStyle = `rgba(3,10,20,${0.78 * alpha})`;
  roundedRect(ctx, cardX, cardY, cardW, cardH, h * 0.018); ctx.fill();
  ctx.fillStyle = `rgba(142,229,189,${alpha})`;
  ctx.font = `700 ${Math.round(h * 0.022)}px Arial`;
  ctx.fillText(beat.title, cardX + w * 0.025, cardY + h * 0.047);
  ctx.fillStyle = `rgba(255,255,255,${alpha})`;
  ctx.font = `500 ${Math.round(h * 0.025)}px Arial`;
  const lines = wrapText(ctx, beat.description, cardW - w * 0.05).slice(0, 2);
  lines.forEach((line, i) => ctx.fillText(line, cardX + w * 0.025, cardY + h * (0.095 + i * 0.038)));
  const progressW = w * 0.89;
  ctx.fillStyle = "rgba(255,255,255,.25)";
  ctx.fillRect((w - progressW) / 2, h * 0.965, progressW, h * 0.005);
  ctx.fillStyle = "#8ee5bd";
  ctx.fillRect((w - progressW) / 2, h * 0.965, progressW * (t / plan.durationSec), h * 0.005);
}

function drawFrame(ctx: CanvasRenderingContext2D, plan: LongVideoPlan, elapsedSec: number) {
  const beat = plan.beats.find((item) => elapsedSec >= item.startSec && elapsedSec < item.endSec) ?? plan.beats[plan.beats.length - 1];
  drawStadium(ctx, plan.width, plan.height, elapsedSec, beat, plan);
}

function recordCanvas(canvas: HTMLCanvasElement, plan: LongVideoPlan, signal?: AbortSignal, onProgress?: (p: LongVideoRenderProgress) => void): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const stream = canvas.captureStream(plan.fps);
    const mimeType = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) { stream.getTracks().forEach((track) => track.stop()); reject(new Error("Deze browser ondersteunt geen WebM-opname.")); return; }
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1_000_000 });
    const chunks: BlobPart[] = [];
    let startedAt = 0;
    let animationFrame = 0;
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      cancelAnimationFrame(animationFrame);
      stream.getTracks().forEach((track) => track.stop());
      if (error) reject(error);
    };
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    recorder.onerror = () => finish(new Error("De browser kon de video-opname niet voltooien."));
    recorder.onstop = () => {
      if (signal?.aborted) { finish(new DOMException("Renderen geannuleerd.", "AbortError")); return; }
      const blob = new Blob(chunks, { type: mimeType });
      if (blob.size < 10_000) { finish(new Error("De browser heeft een lege video-opname gemaakt.")); return; }
      finish();
      resolve(blob);
    };
    const abort = () => { if (recorder.state !== "inactive") recorder.stop(); finish(new DOMException("Renderen geannuleerd.", "AbortError")); };
    signal?.addEventListener("abort", abort, { once: true });
    startedAt = performance.now();
    const frame = (now: number) => {
      if (settled) return;
      if (signal?.aborted) { abort(); return; }
      const elapsed = Math.min(plan.durationSec, (now - startedAt) / 1000);
      drawFrame(canvas.getContext("2d")!, plan, elapsed);
      const percent = Math.min(99, Math.floor(elapsed / plan.durationSec * 100));
      onProgress?.({ percent, elapsedSec: Math.floor(elapsed), totalSec: plan.durationSec, message: `Renderen ${Math.floor(elapsed / 60)}:${String(Math.floor(elapsed % 60)).padStart(2, "0")} / ${Math.floor(plan.durationSec / 60)}:${String(plan.durationSec % 60).padStart(2, "0")} — vaste cameravoering` });
      if (elapsed >= plan.durationSec) {
        if (recorder.state !== "inactive") recorder.stop();
        return;
      }
      animationFrame = requestAnimationFrame(frame);
    };
    recorder.start(1000);
    animationFrame = requestAnimationFrame(frame);
  });
}

export async function renderLongFormVideo(options: {
  prompt: string;
  durationSec: number;
  aspectRatio: VideoAspect;
  signal?: AbortSignal;
  onProgress?: (progress: LongVideoRenderProgress) => void;
}): Promise<LongVideoRenderResult> {
  const plan = createLongVideoPlan(options.prompt, options.durationSec, options.aspectRatio);
  if (options.signal?.aborted) throw new DOMException("Renderen geannuleerd.", "AbortError");
  const canvas = document.createElement("canvas");
  canvas.width = plan.width;
  canvas.height = plan.height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("De browser kon de rendercanvas niet initialiseren.");
  drawFrame(ctx, plan, 0);
  options.onProgress?.({ percent: 0, elapsedSec: 0, totalSec: plan.durationSec, message: "Video voorbereiden — vaste stadionomgeving en cameravoering..." });
  const webm = await recordCanvas(canvas, plan, options.signal, options.onProgress);
  if (options.signal?.aborted) throw new DOMException("Renderen geannuleerd.", "AbortError");
  options.onProgress?.({ percent: 99, elapsedSec: plan.durationSec, totalSec: plan.durationSec, message: "WebM omzetten naar MP4..." });
  const ffmpeg = await getFFmpeg();
  if (options.signal?.aborted) throw new DOMException("Renderen geannuleerd.", "AbortError");
  const terminateOnAbort = () => {
    ffmpegPromise = null;
    ffmpeg.terminate();
  };
  options.signal?.addEventListener("abort", terminateOnAbort, { once: true });
  try {
    await ffmpeg.writeFile("touchline-longform-input.webm", new Uint8Array(await webm.arrayBuffer()));
    if (options.signal?.aborted) throw new DOMException("Renderen geannuleerd.", "AbortError");
    const exitCode = await ffmpeg.exec([
      "-i", "touchline-longform-input.webm",
      "-an", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "27",
      "-pix_fmt", "yuv420p", "-r", String(plan.fps), "-movflags", "+faststart",
      "touchline-longform-output.mp4",
    ]);
    if (options.signal?.aborted) throw new DOMException("Renderen geannuleerd.", "AbortError");
    if (exitCode !== 0) throw new Error("FFmpeg kon de lange video niet omzetten naar MP4.");
    const output = await ffmpeg.readFile("touchline-longform-output.mp4");
    if (options.signal?.aborted) throw new DOMException("Renderen geannuleerd.", "AbortError");
    if (!(output instanceof Uint8Array) || output.byteLength < 10_000) throw new Error("De MP4-export is leeg of ongeldig.");
    const buffer = new ArrayBuffer(output.byteLength);
    new Uint8Array(buffer).set(output);
    const blob = new Blob([buffer], { type: "video/mp4" });
    if (blob.size < 10_000) throw new Error("De MP4-export is te klein om een geldige video te zijn.");
    options.onProgress?.({ percent: 100, elapsedSec: plan.durationSec, totalSec: plan.durationSec, message: "MP4 klaar." });
    return { blob, filename: `touchline-longform-${Date.now()}.mp4`, durationSec: plan.durationSec, width: plan.width, height: plan.height };
  } catch (error) {
    if (options.signal?.aborted) throw new DOMException("Renderen geannuleerd.", "AbortError");
    throw error;
  } finally {
    options.signal?.removeEventListener("abort", terminateOnAbort);
    try { await ffmpeg.deleteFile("touchline-longform-input.webm"); } catch { /* temporary */ }
    try { await ffmpeg.deleteFile("touchline-longform-output.mp4"); } catch { /* temporary */ }
  }
}
