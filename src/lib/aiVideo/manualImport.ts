import type { ExportedShortResult } from "../shortExporter";

const MAX_IMPORT_BYTES = 500 * 1024 * 1024;

function waitForVideoMetadata(url: string): Promise<{ durationSec: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error("De MP4-metadata kon niet binnen 30 seconden worden gelezen."));
    }, 30_000);
    const cleanup = () => {
      window.clearTimeout(timeout);
      video.removeAttribute("src");
      video.load();
    };
    video.onloadedmetadata = () => {
      const result = { durationSec: video.duration, width: video.videoWidth, height: video.videoHeight };
      cleanup();
      resolve(result);
    };
    video.onerror = () => {
      cleanup();
      reject(new Error("De browser kan dit MP4-bestand niet openen."));
    };
    video.src = url;
    video.load();
  });
}

/** Imports a real user-selected MP4 from the interactive Colab notebook. */
export async function importColabMp4(
  file: File,
  suggestedTitle = ""
): Promise<ExportedShortResult> {
  if (!file || file.size < 16 || file.size > MAX_IMPORT_BYTES) {
    throw new Error("Kies een MP4-bestand tussen 16 bytes en 500 MB.");
  }
  if (file.type && file.type.toLowerCase() !== "video/mp4") {
    throw new Error("Alleen echte video/mp4-bestanden worden geaccepteerd.");
  }
  if (!file.name.toLowerCase().endsWith(".mp4")) {
    throw new Error("Het bestand moet de extensie .mp4 hebben.");
  }
  const header = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const boxType = String.fromCharCode(...header.slice(4, 8));
  const boxSize = new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(0);
  if (boxType !== "ftyp" || boxSize < 16 || boxSize > file.size) {
    throw new Error("Dit bestand heeft geen geldige MP4-containerheader.");
  }
  if (!globalThis.crypto?.subtle) {
    throw new Error("Deze browser ondersteunt geen SHA-256-controle.");
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  if (!digest || file.size < 100_000) {
    throw new Error("Het MP4-bestand lijkt onvolledig of ongeldig.");
  }
  const url = URL.createObjectURL(file);
  try {
    const metadata = await waitForVideoMetadata(url);
    if (
      !Number.isFinite(metadata.durationSec) ||
      metadata.durationSec < 1 ||
      metadata.durationSec > 300 ||
      metadata.width <= 0 ||
      metadata.height <= 0
    ) {
      throw new Error("De video heeft ongeldige duur- of afmetingsmetadata.");
    }
    return {
      url,
      blob: file,
      filename: file.name,
      mimeType: "video/mp4",
      durationSec: metadata.durationSec,
      ...(suggestedTitle.trim() ? { suggestedTitle: suggestedTitle.trim().slice(0, 100) } : {}),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}
