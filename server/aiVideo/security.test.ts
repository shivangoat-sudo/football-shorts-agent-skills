import assert from "node:assert/strict";
import test from "node:test";
import {
  readBearerToken,
  validateFirebaseTokenClaims,
} from "./firebaseAuth";
import {
  parseGenerationRequest,
  parseModelCapabilities,
  parseWorkerJob,
} from "./protocol";
import { getWorkerConfiguration } from "./workerClient";

const now = 1_800_000_000;
const validClaims = {
  aud: "test-project",
  iss: "https://securetoken.google.com/test-project",
  sub: "firebase-user-123",
  iat: now - 60,
  auth_time: now - 120,
  exp: now + 300,
};

test("Firebase ID token claims accept the configured project and valid timestamps", () => {
  assert.doesNotThrow(() => validateFirebaseTokenClaims(validClaims, "test-project", now));
});

test("Firebase ID token claims reject wrong audience, issuer, expiry and subject", () => {
  assert.throws(() => validateFirebaseTokenClaims({ ...validClaims, aud: "other" }, "test-project", now));
  assert.throws(() => validateFirebaseTokenClaims({ ...validClaims, iss: "https://example.test" }, "test-project", now));
  assert.throws(() => validateFirebaseTokenClaims({ ...validClaims, exp: now - 1 }, "test-project", now));
  assert.throws(() => validateFirebaseTokenClaims({ ...validClaims, sub: "" }, "test-project", now));
  assert.throws(() => validateFirebaseTokenClaims({ ...validClaims, iat: now + 120 }, "test-project", now));
});

test("Bearer token parsing is strict and case-insensitive", () => {
  assert.equal(readBearerToken("Bearer abc.def.ghi"), "abc.def.ghi");
  assert.equal(readBearerToken("bearer abc"), "abc");
  assert.equal(readBearerToken("Basic abc"), null);
  assert.equal(readBearerToken("Bearer a b"), null);
});

function validRequest() {
  return {
    contractVersion: 1,
    prompt: "Cinematic football scene",
    durationSec: 30,
    aspectRatio: "9:16",
    language: "English",
    modelId: "test-model",
    resolution: "1080p",
    characters: [{
      id: "character-1",
      name: "Player",
      appearanceNotes: "Red shirt",
      continuityNotes: "Same shirt throughout",
      referenceUploadIds: ["upload-ref-0001"],
    }],
    scenes: [{
      id: "scene-1",
      startSec: 0,
      endSec: 30,
      action: "Walks onto the pitch",
      camera: "Wide shot",
      location: "Stadium",
      characterIds: ["character-1"],
      dialogue: "",
      audioNotes: "",
    }],
  };
}

test("server request parser accepts valid input and rejects malformed/oversized input", () => {
  assert.ok(parseGenerationRequest(validRequest()));
  assert.equal(parseGenerationRequest({ ...validRequest(), durationSec: 301 }), null);
  assert.equal(parseGenerationRequest({ ...validRequest(), prompt: "x".repeat(10_001) }), null);
  assert.equal(parseGenerationRequest({ ...validRequest(), scenes: [] }), null);
  assert.equal(parseGenerationRequest({
    ...validRequest(),
    characters: [{ ...validRequest().characters[0], referenceUploadIds: ["short"] }],
  }), null);
});

test("worker capability parser accepts verified model metadata and rejects incomplete metadata", () => {
  const model = {
    modelId: "test-model",
    displayName: "Test video model",
    supportsVideo: true,
    supportsReferenceImages: true,
    supportsMultipleReferenceImages: false,
    supportedAspectRatios: ["9:16", "16:9"],
    supportedResolutions: ["720p", "1080p"],
    maxSingleClipDurationSec: 15,
    maxReferenceImagesPerCharacter: 1,
    metadataVersion: "v1",
  };
  assert.equal(parseModelCapabilities({ models: [model] })?.length, 1);
  assert.equal(parseModelCapabilities({ models: [{ ...model, supportsVideo: "yes" }] }), null);
});

test("worker job parser rejects non-HTTPS and unapproved output hosts", () => {
  const job = {
    contractVersion: 1,
    id: "job_123",
    status: "completed",
    progressPercent: 100,
    statusMessage: "Validated",
    createdAt: "2026-12-18T10:00:00.000Z",
    updatedAt: "2026-12-18T10:01:00.000Z",
    output: {
      downloadUrl: "https://evil.example/output.mp4",
      filename: "output.mp4",
      mimeType: "video/mp4",
      durationSec: 30,
      width: 1080,
      height: 1920,
      sha256: "a".repeat(64),
    },
  };
  assert.equal(parseWorkerJob(job, new Set(["worker.example"])), null);
  assert.equal(parseWorkerJob({
    ...job,
    output: { ...job.output, downloadUrl: "http://worker.example/output.mp4" },
  }, new Set(["worker.example"])), null);
});

test("worker configuration rejects insecure production URLs and missing tokens", () => {
  assert.equal(getWorkerConfiguration({
    NODE_ENV: "production",
    AI_VIDEO_WORKER_URL: "http://worker.example",
    AI_VIDEO_WORKER_TOKEN: "s".repeat(32),
  } as NodeJS.ProcessEnv), null);
  assert.equal(getWorkerConfiguration({
    NODE_ENV: "production",
    AI_VIDEO_WORKER_URL: "https://worker.example",
  } as NodeJS.ProcessEnv), null);
  assert.ok(getWorkerConfiguration({
    NODE_ENV: "production",
    AI_VIDEO_WORKER_URL: "https://worker.example",
    AI_VIDEO_WORKER_TOKEN: "s".repeat(32),
  } as NodeJS.ProcessEnv));
});
