import type { ExportedShortResult } from "../shortExporter";
import { AI_VIDEO_CONTRACT_VERSION, type AIVideoJob } from "./types";

/**
 * Converts only a completed, worker-validated MP4 into the existing publisher
 * contract. The worker remains responsible for ffprobe and full decode QC.
 */
export async function createAIVideoExportedShortResult(
  job: AIVideoJob,
  blob: Blob,
  createObjectUrl: (value: Blob) => string = (value) => URL.createObjectURL(value)
): Promise<ExportedShortResult> {
  if (job.contractVersion !== AI_VIDEO_CONTRACT_VERSION) {
    throw new Error("Onbekende AI-video contractversie.");
  }
  if (job.status !== "completed" || !job.output) {
    throw new Error("Alleen een voltooide generatie met gevalideerde output kan worden doorgestuurd.");
  }

  const output = job.output;
  if (
    output.mimeType !== "video/mp4" ||
    !output.filename.toLowerCase().endsWith(".mp4") ||
    !output.downloadUrl.trim() ||
    !Number.isFinite(output.durationSec) ||
    output.durationSec < 1 ||
    output.durationSec > 300 ||
    !Number.isInteger(output.width) ||
    output.width <= 0 ||
    !Number.isInteger(output.height) ||
    output.height <= 0 ||
    !/^[a-f0-9]{64}$/i.test(output.sha256)
  ) {
    throw new Error("De worker-outputmetadata is ongeldig; upload is geblokkeerd.");
  }

  if (
    blob.size < 12 ||
    blob.type.toLowerCase().split(";")[0].trim() !== "video/mp4"
  ) {
    throw new Error("De ontvangen output is geen geldig getypeerd MP4-bestand.");
  }

  const header = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  const boxType = String.fromCharCode(...header.slice(4, 8));
  const boxSize = new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(0);
  if (boxType !== "ftyp" || header.length < 16 || boxSize < 16 || boxSize > blob.size) {
    throw new Error("De MP4-containerheader ontbreekt of is afgekapt; upload is geblokkeerd.");
  }

  if (!globalThis.crypto?.subtle) {
    throw new Error("SHA-256-controle wordt niet ondersteund; upload is geblokkeerd.");
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  const actualSha256 = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  if (actualSha256 !== output.sha256.toLowerCase()) {
    throw new Error("De MP4-hash komt niet overeen met de worker-manifest; upload is geblokkeerd.");
  }

  const url = createObjectUrl(blob);
  if (!url) throw new Error("Er kon geen preview-URL voor de MP4 worden aangemaakt.");

  return {
    url,
    blob,
    filename: output.filename,
    mimeType: output.mimeType,
    durationSec: output.durationSec,
    ...(output.suggestedTitle ? { suggestedTitle: output.suggestedTitle } : {}),
  };
}
