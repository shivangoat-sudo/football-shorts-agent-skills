import { createAIVideoExportedShortResult } from "./handoff";
import { validateAIVideoDraft, validateAIVideoGenerationRequest } from "./validation";
import {
  AI_VIDEO_CONTRACT_VERSION,
  AI_VIDEO_COLAB_ASPECT_RATIOS,
  type AIVideoDraft,
  type AIVideoGenerationRequest,
  type AIVideoJob,
  type AIVideoModelCapabilities,
} from "./types";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function makeDraft(overrides: Partial<AIVideoDraft> = {}): AIVideoDraft {
  return {
    prompt: "A cinematic football story",
    durationSec: 30,
    aspectRatio: "9:16",
    language: "English",
    characters: [
      {
        id: "character-1",
        name: "Main character",
        appearanceNotes: "Short dark hair",
        continuityNotes: "Keep the same jacket",
        referenceImages: [
          { id: "image-1", file: {} as File, label: "Front view" },
        ],
      },
    ],
    scenes: [
      {
        id: "scene-1",
        startSec: 0,
        endSec: 10,
        action: "Walks into the stadium",
        camera: "Wide tracking shot",
        location: "Tunnel",
        characterIds: ["character-1"],
        dialogue: "",
        audioNotes: "",
      },
      {
        id: "scene-2",
        startSec: 10,
        endSec: 30,
        action: "Looks toward the pitch",
        camera: "Slow close-up",
        location: "Sideline",
        characterIds: ["character-1"],
        dialogue: "",
        audioNotes: "",
      },
    ],
    ...overrides,
  };
}

const capabilities: AIVideoModelCapabilities = {
  modelId: "verified-video-model",
  displayName: "Verified video model",
  supportsVideo: true,
  supportsReferenceImages: true,
  supportsMultipleReferenceImages: true,
  supportedAspectRatios: ["9:16", "16:9"],
  supportedResolutions: ["720p", "1080p"],
  maxSingleClipDurationSec: 25,
  maxReferenceImagesPerCharacter: 4,
  metadataVersion: "provider-schema-2026-12",
};

function makeRequest(overrides: Partial<AIVideoGenerationRequest> = {}): AIVideoGenerationRequest {
  return {
    contractVersion: AI_VIDEO_CONTRACT_VERSION,
    prompt: "A cinematic football story",
    durationSec: 30,
    aspectRatio: "9:16",
    language: "English",
    modelId: capabilities.modelId,
    resolution: "1080p",
    characters: [{
      id: "character-1",
      name: "Main character",
      appearanceNotes: "Short dark hair",
      continuityNotes: "Keep the same jacket",
      referenceUploadIds: ["upload-image-1"],
    }],
    scenes: makeDraft().scenes,
    ...overrides,
  };
}

function makeCompletedJob(overrides: Partial<AIVideoJob> = {}): AIVideoJob {
  return {
    contractVersion: AI_VIDEO_CONTRACT_VERSION,
    id: "job-1",
    status: "completed",
    progressPercent: 100,
    statusMessage: "Output validated",
    createdAt: "2026-12-18T10:00:00.000Z",
    updatedAt: "2026-12-18T10:01:00.000Z",
    output: {
      downloadUrl: "https://worker.example.test/output/job-1.mp4",
      filename: "generated-video.mp4",
      mimeType: "video/mp4",
      durationSec: 30,
      width: 1920,
      height: 1080,
      sha256: "a".repeat(64),
      suggestedTitle: "A football story",
    },
    ...overrides,
  };
}

async function sha256(blob: Blob): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function jobForBlob(blob: Blob, overrides: Partial<AIVideoJob> = {}): Promise<AIVideoJob> {
  const base = makeCompletedJob(overrides);
  return {
    ...base,
    ...overrides,
    output: base.output
      ? { ...base.output, sha256: await sha256(blob) }
      : undefined,
  };
}

const tests: Array<[string, () => void | Promise<void>]> = [
  ["exposes only aspect ratios supported by the current Colab renderer", () => {
    assert(
      AI_VIDEO_COLAB_ASPECT_RATIOS.join(",") === "9:16,16:9",
      "Colab UI options must match the notebook's supported aspect ratios"
    );
  }],
  ["accepts a complete 30-second draft with a continuous timeline", () => {
    assert(validateAIVideoDraft(makeDraft()).length === 0, "valid draft was rejected");
  }],
  ["rejects durations outside 10–300 whole seconds", () => {
    for (const durationSec of [9, 301, 20.5]) {
      assert(
        validateAIVideoDraft(makeDraft({ durationSec })).some((issue) => issue.path === "durationSec"),
        `duration ${durationSec} was accepted`
      );
    }
  }],
  ["rejects missing prompt, language, character reference and scenes", () => {
    const draft = makeDraft({
      prompt: " ",
      language: " ",
      characters: [{ ...makeDraft().characters[0], referenceImages: [] }],
      scenes: [],
    });
    const paths = validateAIVideoDraft(draft).map((issue) => issue.path);
    for (const path of ["prompt", "language", "characters[0].referenceImages", "scenes"]) {
      assert(paths.includes(path), `missing validation error for ${path}`);
    }
  }],
  ["rejects gaps, overlaps and incomplete scene coverage", () => {
    const base = makeDraft();
    const gap = makeDraft({
      scenes: [{ ...base.scenes[0], endSec: 9 }, { ...base.scenes[1], startSec: 10 }],
    });
    assert(validateAIVideoDraft(gap).some((issue) => issue.code === "invalid_timeline"), "gap was accepted");

    const overlap = makeDraft({
      scenes: [{ ...base.scenes[0], endSec: 11 }, { ...base.scenes[1], startSec: 10 }],
    });
    assert(validateAIVideoDraft(overlap).some((issue) => issue.code === "invalid_timeline"), "overlap was accepted");

    const incomplete = makeDraft({
      scenes: [{ ...base.scenes[0], endSec: 10 }],
    });
    assert(validateAIVideoDraft(incomplete).some((issue) => issue.code === "invalid_timeline"), "incomplete timeline was accepted");
  }],
  ["rejects scene references to unknown characters", () => {
    const draft = makeDraft({
      scenes: [{ ...makeDraft().scenes[0], endSec: 30, characterIds: ["missing"] }],
    });
    assert(validateAIVideoDraft(draft).some((issue) => issue.code === "invalid_reference"), "unknown character was accepted");
  }],
  ["rejects duplicate scene and character identifiers", () => {
    const draft = makeDraft();
    const duplicate = makeDraft({
      characters: [draft.characters[0], { ...draft.characters[0], name: "Second" }],
      scenes: [
        draft.scenes[0],
        { ...draft.scenes[1], id: draft.scenes[0].id, startSec: 10 },
      ],
    });
    assert(validateAIVideoDraft(duplicate).some((issue) => issue.code === "duplicate_id"), "duplicate ID was accepted");
  }],
  ["accepts a request matching live model capabilities", () => {
    const issues = validateAIVideoGenerationRequest(makeRequest(), capabilities);
    assert(issues.length === 0, `valid request rejected: ${JSON.stringify(issues)}`);
  }],
  ["rejects unsupported aspect ratio, resolution and model configuration", () => {
    const badRequest = makeRequest({
      aspectRatio: "4:3" as AIVideoGenerationRequest["aspectRatio"],
      resolution: "4K",
      modelId: "unverified-model",
    });
    const issues = validateAIVideoGenerationRequest(badRequest, capabilities);
    for (const code of ["unsupported_aspect_ratio", "unsupported_resolution", "unsupported_model"]) {
      assert(issues.some((issue) => issue.code === code), `missing error for ${code}`);
    }
  }],
  ["rejects a scene longer than the model's verified per-clip limit", () => {
    const request = makeRequest({
      scenes: [{ ...makeDraft().scenes[0], endSec: 30 }],
    });
    assert(
      validateAIVideoGenerationRequest(request, capabilities).some((issue) => issue.code === "unsupported_feature"),
      "overlong model clip was accepted"
    );
  }],
  ["maps a completed, validated MP4 to the existing publishing contract", async () => {
    const ftyp = new Uint8Array(16);
    ftyp.set([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
    const blob = new Blob([ftyp], { type: "video/mp4" });
    const result = await createAIVideoExportedShortResult(
      await jobForBlob(blob),
      blob,
      () => "blob:test-preview"
    );
    assert(result.blob === blob, "publisher did not receive the original MP4 blob");
    assert(result.url === "blob:test-preview", "preview URL was not preserved");
    assert(result.mimeType === "video/mp4", "MP4 MIME type was not preserved");
    assert(result.filename === "generated-video.mp4", "filename was not preserved");
    assert(result.durationSec === 30, "measured duration was not preserved");
    assert(result.suggestedTitle === "A football story", "suggested title was not preserved");
  }],
  ["blocks failed jobs from being handed to the publisher", async () => {
    const ftyp = new Uint8Array(16);
    ftyp.set([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
    const blob = new Blob([ftyp], { type: "video/mp4" });
    let blocked = false;
    try {
      await createAIVideoExportedShortResult(
        await jobForBlob(blob, { status: "failed" }),
        blob,
        () => "blob:should-not-exist"
      );
    } catch {
      blocked = true;
    }
    assert(blocked, "failed job was offered to the publisher");
  }],
  ["blocks non-MP4 blobs and invalid output metadata", async () => {
    const invalidBlob = new Blob(["not a video"], { type: "video/webm" });
    let blocked = false;
    try {
      await createAIVideoExportedShortResult(await jobForBlob(invalidBlob), invalidBlob, () => "blob:nope");
    } catch {
      blocked = true;
    }
    assert(blocked, "non-MP4 output was accepted");
  }],
];

for (const [name, run] of tests) {
  await run();
  console.log(`PASS ${name}`);
}
console.log(`Passed ${tests.length} AI Video Studio validation and handoff tests.`);
