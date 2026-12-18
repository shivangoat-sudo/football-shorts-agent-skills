import {
  AI_VIDEO_ASPECT_RATIOS,
  AI_VIDEO_CONTRACT_VERSION,
  AI_VIDEO_MAX_DURATION_SEC,
  AI_VIDEO_MIN_DURATION_SEC,
  type AIVideoAspectRatio,
  type AIVideoGenerationRequest,
  type AIVideoJob,
  type AIVideoModelCapabilities,
} from "../../src/lib/aiVideo/types";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function boundedString(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

export function parseGenerationRequest(value: unknown): AIVideoGenerationRequest | null {
  if (!isRecord(value)) return null;
  if (
    value.contractVersion !== AI_VIDEO_CONTRACT_VERSION ||
    !boundedString(value.prompt, 10_000) ||
    !Number.isInteger(value.durationSec) ||
    (value.durationSec as number) < AI_VIDEO_MIN_DURATION_SEC ||
    (value.durationSec as number) > AI_VIDEO_MAX_DURATION_SEC ||
    typeof value.aspectRatio !== "string" ||
    !AI_VIDEO_ASPECT_RATIOS.includes(value.aspectRatio as AIVideoAspectRatio) ||
    !boundedString(value.language, 40) ||
    !boundedString(value.modelId, 120) ||
    !boundedString(value.resolution, 24) ||
    !Array.isArray(value.characters) ||
    value.characters.length > 12 ||
    !Array.isArray(value.scenes) ||
    value.scenes.length === 0 ||
    value.scenes.length > 60
  ) return null;

  const characters: AIVideoGenerationRequest["characters"] = [];
  for (const item of value.characters) {
    if (
      !isRecord(item) ||
      !boundedString(item.id, 128) ||
      !boundedString(item.name, 120) ||
      typeof item.appearanceNotes !== "string" ||
      item.appearanceNotes.length > 2000 ||
      typeof item.continuityNotes !== "string" ||
      item.continuityNotes.length > 2000 ||
      !Array.isArray(item.referenceUploadIds) ||
      item.referenceUploadIds.length === 0 ||
      item.referenceUploadIds.length > 8 ||
      !item.referenceUploadIds.every((id) =>
        typeof id === "string" && /^[A-Za-z0-9_-]{8,128}$/.test(id)
      )
    ) return null;

    characters.push({
      id: item.id,
      name: item.name,
      appearanceNotes: item.appearanceNotes,
      continuityNotes: item.continuityNotes,
      referenceUploadIds: [...item.referenceUploadIds],
    });
  }

  const scenes: AIVideoGenerationRequest["scenes"] = [];
  for (const item of value.scenes) {
    if (
      !isRecord(item) ||
      !boundedString(item.id, 128) ||
      !Number.isFinite(item.startSec) ||
      !Number.isFinite(item.endSec) ||
      typeof item.action !== "string" ||
      item.action.trim().length === 0 ||
      item.action.length > 4000 ||
      typeof item.camera !== "string" ||
      item.camera.length > 1000 ||
      typeof item.location !== "string" ||
      item.location.length > 1000 ||
      typeof item.dialogue !== "string" ||
      item.dialogue.length > 4000 ||
      typeof item.audioNotes !== "string" ||
      item.audioNotes.length > 2000 ||
      !Array.isArray(item.characterIds) ||
      item.characterIds.length > 12 ||
      !item.characterIds.every((id) => typeof id === "string" && id.length <= 128)
    ) return null;

    scenes.push({
      id: item.id,
      startSec: item.startSec as number,
      endSec: item.endSec as number,
      action: item.action,
      camera: item.camera,
      location: item.location,
      dialogue: item.dialogue,
      audioNotes: item.audioNotes,
      characterIds: [...item.characterIds],
    });
  }

  return {
    contractVersion: AI_VIDEO_CONTRACT_VERSION,
    prompt: value.prompt,
    durationSec: value.durationSec as number,
    aspectRatio: value.aspectRatio as AIVideoAspectRatio,
    language: value.language,
    modelId: value.modelId,
    resolution: value.resolution,
    characters,
    scenes,
  };
}

export function parseModelCapabilities(value: unknown): AIVideoModelCapabilities[] | null {
  if (!isRecord(value) || !Array.isArray(value.models) || value.models.length === 0 || value.models.length > 50) return null;
  const models: AIVideoModelCapabilities[] = [];
  const modelIds = new Set<string>();

  for (const item of value.models) {
    if (
      !isRecord(item) ||
      !boundedString(item.modelId, 120) ||
      !boundedString(item.displayName, 160) ||
      typeof item.supportsVideo !== "boolean" ||
      typeof item.supportsReferenceImages !== "boolean" ||
      typeof item.supportsMultipleReferenceImages !== "boolean" ||
      !Array.isArray(item.supportedAspectRatios) ||
      !item.supportedAspectRatios.every((ratio) =>
        typeof ratio === "string" && AI_VIDEO_ASPECT_RATIOS.includes(ratio as AIVideoAspectRatio)
      ) ||
      !Array.isArray(item.supportedResolutions) ||
      !item.supportedResolutions.every((resolution) => boundedString(resolution, 24)) ||
      !Number.isFinite(item.maxSingleClipDurationSec) ||
      (item.maxSingleClipDurationSec as number) <= 0 ||
      (item.maxSingleClipDurationSec as number) > AI_VIDEO_MAX_DURATION_SEC ||
      !Number.isInteger(item.maxReferenceImagesPerCharacter) ||
      (item.maxReferenceImagesPerCharacter as number) < 0 ||
      (item.maxReferenceImagesPerCharacter as number) > 20 ||
      !boundedString(item.metadataVersion, 120)
    ) return null;

    if (modelIds.has(item.modelId)) return null;
    modelIds.add(item.modelId);
    models.push({
      modelId: item.modelId,
      displayName: item.displayName,
      supportsVideo: item.supportsVideo,
      supportsReferenceImages: item.supportsReferenceImages,
      supportsMultipleReferenceImages: item.supportsMultipleReferenceImages,
      supportedAspectRatios: item.supportedAspectRatios as AIVideoAspectRatio[],
      supportedResolutions: item.supportedResolutions as string[],
      maxSingleClipDurationSec: item.maxSingleClipDurationSec as number,
      maxReferenceImagesPerCharacter: item.maxReferenceImagesPerCharacter as number,
      metadataVersion: item.metadataVersion,
    });
  }
  return models;
}

const JOB_STATUSES = new Set([
  "draft", "validating", "queued", "running", "assembling",
  "validating_output", "completed", "failed", "cancelled",
]);

export function parseWorkerJob(
  value: unknown,
  allowedOutputHosts: Set<string>
): AIVideoJob | null {
  if (
    !isRecord(value) ||
    value.contractVersion !== AI_VIDEO_CONTRACT_VERSION ||
    !boundedString(value.id, 128) ||
    !/^[A-Za-z0-9_-]+$/.test(value.id) ||
    typeof value.status !== "string" ||
    !JOB_STATUSES.has(value.status) ||
    typeof value.statusMessage !== "string" ||
    value.statusMessage.length > 500 ||
    typeof value.createdAt !== "string" ||
    Number.isNaN(Date.parse(value.createdAt)) ||
    typeof value.updatedAt !== "string" ||
    Number.isNaN(Date.parse(value.updatedAt)) ||
    !(value.progressPercent === null ||
      (typeof value.progressPercent === "number" &&
        Number.isFinite(value.progressPercent) &&
        value.progressPercent >= 0 &&
        value.progressPercent <= 100))
  ) return null;

  let output: AIVideoJob["output"];
  if (value.output !== undefined) {
    if (
      !isRecord(value.output) ||
      typeof value.output.downloadUrl !== "string" ||
      typeof value.output.filename !== "string" ||
      !/^[A-Za-z0-9._-]{1,180}\.mp4$/i.test(value.output.filename) ||
      value.output.mimeType !== "video/mp4" ||
      !Number.isFinite(value.output.durationSec) ||
      (value.output.durationSec as number) < 1 ||
      (value.output.durationSec as number) > AI_VIDEO_MAX_DURATION_SEC ||
      !Number.isInteger(value.output.width) ||
      (value.output.width as number) <= 0 ||
      (value.output.width as number) > 16384 ||
      !Number.isInteger(value.output.height) ||
      (value.output.height as number) <= 0 ||
      (value.output.height as number) > 16384 ||
      typeof value.output.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/i.test(value.output.sha256)
    ) return null;

    let downloadUrl: URL;
    try {
      downloadUrl = new URL(value.output.downloadUrl);
    } catch {
      return null;
    }
    if (
      downloadUrl.protocol !== "https:" ||
      downloadUrl.username ||
      downloadUrl.password ||
      downloadUrl.port !== "" ||
      !allowedOutputHosts.has(downloadUrl.hostname.toLowerCase())
    ) return null;

    output = {
      downloadUrl: downloadUrl.toString(),
      filename: value.output.filename,
      mimeType: "video/mp4",
      durationSec: value.output.durationSec as number,
      width: value.output.width as number,
      height: value.output.height as number,
      sha256: value.output.sha256,
      ...(typeof value.output.suggestedTitle === "string"
        ? { suggestedTitle: value.output.suggestedTitle.slice(0, 200) }
        : {}),
    };
  }
  if (value.status === "completed" && !output) return null;
  if (value.status !== "completed" && output) return null;

  let error: AIVideoJob["error"];
  if (value.error !== undefined) {
    if (
      !isRecord(value.error) ||
      !boundedString(value.error.code, 100) ||
      typeof value.error.message !== "string" ||
      value.error.message.length > 500 ||
      typeof value.error.retryable !== "boolean"
    ) return null;
    error = {
      code: value.error.code,
      message: value.error.message,
      retryable: value.error.retryable,
    };
  }

  return {
    contractVersion: AI_VIDEO_CONTRACT_VERSION,
    id: value.id,
    status: value.status as AIVideoJob["status"],
    progressPercent: value.progressPercent as number | null,
    statusMessage: value.statusMessage,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    ...(output ? { output } : {}),
    ...(error ? { error } : {}),
  };
}
