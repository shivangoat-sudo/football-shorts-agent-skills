import { validateAIVideoGenerationRequest } from "../../src/lib/aiVideo/validation";
import type { AIVideoValidationIssue } from "../../src/lib/aiVideo/types";
import { readBearerToken, verifyFirebaseIdToken } from "./firebaseAuth";
import {
  createWorkerJob,
  fetchWorkerCapabilities,
  fetchWorkerJob,
  cancelWorkerJob,
  getWorkerConfiguration,
  WorkerRequestError,
  WorkerUnavailableError,
} from "./workerClient";
import { isRecord, parseGenerationRequest } from "./protocol";
import firebaseConfig from "../../firebase-applet-config.json";

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID?.trim() || firebaseConfig.projectId;
const requestWindows = new Map<string, { startedAt: number; count: number }>();
const jobWindows = new Map<string, { startedAt: number; count: number }>();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function allowRequest(
  bucket: Map<string, { startedAt: number; count: number }>,
  key: string,
  maximum: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const current = bucket.get(key);
  if (!current || now - current.startedAt >= windowMs) {
    bucket.set(key, { startedAt: now, count: 1 });
    return true;
  }
  if (current.count >= maximum) return false;
  current.count += 1;
  if (bucket.size > 2000) {
    for (const [entry, value] of bucket) {
      if (now - value.startedAt > windowMs * 2) bucket.delete(entry);
    }
  }
  return true;
}

function routePath(pathname: string): string {
  return pathname
    .replace(/^\/\.netlify\/functions\/ai-video/, "")
    .replace(/^\/api\/ai-video/, "")
    .replace(/\/+$/, "") || "/";
}

function validationResponse(issues: AIVideoValidationIssue[]) {
  return json({ error: "De generatie-instellingen zijn ongeldig.", issues }, 422);
}

function workerErrorResponse(error: unknown): Response {
  if (error instanceof WorkerRequestError) {
    return json({ error: error.message }, error.status);
  }
  if (error instanceof WorkerUnavailableError) {
    return json({ error: error.message, code: "AI_VIDEO_WORKER_UNAVAILABLE" }, 503);
  }
  return json({ error: "Er ging iets mis bij de video-worker." }, 502);
}

export async function handleAIVideoRequest(request: Request): Promise<Response> {
  if (!PROJECT_ID) return json({ error: "De server mist FIREBASE_PROJECT_ID." }, 503);
  if (!["GET", "POST", "DELETE"].includes(request.method)) {
    return json({ error: "Deze HTTP-methode wordt niet ondersteund." }, 405);
  }

  const token = readBearerToken(request.headers.get("authorization") ?? undefined);
  if (!token) return json({ error: "Log in om AI Video Studio te gebruiken." }, 401);

  let uid: string;
  try {
    ({ uid } = await verifyFirebaseIdToken(token, PROJECT_ID));
  } catch {
    return json({ error: "Je inlogsessie is ongeldig of verlopen. Log opnieuw in." }, 401);
  }

  if (!allowRequest(requestWindows, uid, 60, 60_000)) {
    return json({ error: "Te veel verzoeken. Probeer het over een minuut opnieuw." }, 429);
  }

  const path = routePath(new URL(request.url).pathname);
  const config = getWorkerConfiguration();

  if (request.method === "GET" && (path === "/" || path === "/status")) {
    if (!config) {
      return json({
        authenticated: true,
        worker: { status: "unconfigured", configured: false, available: false },
        models: [],
        message: "Er is nog geen AI-video-worker geconfigureerd.",
      });
    }
    try {
      const models = await fetchWorkerCapabilities(config);
      return json({
        authenticated: true,
        worker: { status: "ready", configured: true, available: true },
        models,
      });
    } catch (error) {
      return workerErrorResponse(error);
    }
  }

  if (request.method === "GET" && path === "/capabilities") {
    if (!config) {
      return json({
        error: "Er is nog geen AI-video-worker geconfigureerd.",
        code: "AI_VIDEO_WORKER_UNAVAILABLE",
      }, 503);
    }
    try {
      return json({ models: await fetchWorkerCapabilities(config) });
    } catch (error) {
      return workerErrorResponse(error);
    }
  }

  if (request.method === "POST" && path === "/jobs") {
    if (!config) {
      return json({
        error: "Video genereren is nog niet beschikbaar: de GPU-worker is niet gekoppeld.",
        code: "AI_VIDEO_WORKER_UNAVAILABLE",
      }, 503);
    }
    if (!allowRequest(jobWindows, uid, 5, 60_000)) {
      return json({ error: "Je hebt te veel generatieopdrachten gestart. Wacht even." }, 429);
    }
    if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
      return json({ error: "Gebruik application/json voor generatieverzoeken." }, 415);
    }
    const idempotencyKey = request.headers.get("idempotency-key")?.trim() ?? "";
    if (!/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
      return json({ error: "Een geldige Idempotency-Key is verplicht." }, 400);
    }

    let body: unknown;
    try {
      const raw = await request.text();
      if (raw.length > 512 * 1024) return json({ error: "Het generatieverzoek is te groot." }, 413);
      body = JSON.parse(raw);
    } catch {
      return json({ error: "Het generatieverzoek bevat geen geldige JSON." }, 400);
    }
    const requestBody = isRecord(body) ? parseGenerationRequest(body.request) : null;
    if (!requestBody) {
      return json({ error: "Het generatieverzoek heeft een ongeldig formaat." }, 400);
    }

    try {
      const models = await fetchWorkerCapabilities(config);
      const model = models.find((candidate) => candidate.modelId === requestBody.modelId);
      if (!model) {
        return validationResponse([{
          path: "modelId",
          code: "unsupported_model",
          message: "Het gekozen model staat niet in de actuele worker-capabilities.",
        }]);
      }
      const issues = validateAIVideoGenerationRequest(requestBody, model);
      if (issues.length > 0) return validationResponse(issues);

      const job = await createWorkerJob(config, uid, requestBody, idempotencyKey);
      return json({ job }, 202);
    } catch (error) {
      return workerErrorResponse(error);
    }
  }

  const jobMatch = path.match(/^\/jobs\/([A-Za-z0-9_-]{1,128})$/);
  if (jobMatch && (request.method === "GET" || request.method === "DELETE")) {
    if (!config) {
      return json({
        error: "De AI-video-worker is niet geconfigureerd.",
        code: "AI_VIDEO_WORKER_UNAVAILABLE",
      }, 503);
    }
    try {
      if (request.method === "DELETE") {
        await cancelWorkerJob(config, uid, jobMatch[1]);
        return json({ cancelled: true });
      }
      const job = await fetchWorkerJob(config, uid, jobMatch[1]);
      return json({ job });
    } catch (error) {
      return workerErrorResponse(error);
    }
  }

  return json({ error: "AI Video Studio-endpoint niet gevonden." }, 404);
}
