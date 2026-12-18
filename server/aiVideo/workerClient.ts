import type {
  AIVideoGenerationRequest,
  AIVideoJob,
  AIVideoModelCapabilities,
} from "../../src/lib/aiVideo/types";
import { parseModelCapabilities, parseWorkerJob } from "./protocol";

export class WorkerUnavailableError extends Error {
  constructor(message = "De video-worker is niet beschikbaar.") {
    super(message);
    this.name = "WorkerUnavailableError";
  }
}

export class WorkerRequestError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = "WorkerRequestError";
  }
}

export interface WorkerConfiguration {
  baseUrl: URL;
  token: string;
  allowedOutputHosts: Set<string>;
}

export function getWorkerConfiguration(
  env: NodeJS.ProcessEnv = process.env
): WorkerConfiguration | null {
  const rawUrl = env.AI_VIDEO_WORKER_URL?.trim();
  const token = env.AI_VIDEO_WORKER_TOKEN?.trim();
  if (!rawUrl || !token || token.length < 32) return null;

  let baseUrl: URL;
  try {
    baseUrl = new URL(rawUrl);
  } catch {
    return null;
  }
  const localHttp =
    env.NODE_ENV !== "production" &&
    ["localhost", "127.0.0.1", "::1"].includes(baseUrl.hostname);
  if (
    (baseUrl.protocol !== "https:" && !(localHttp && baseUrl.protocol === "http:")) ||
    baseUrl.username ||
    baseUrl.password ||
    baseUrl.search ||
    baseUrl.hash
  ) return null;

  baseUrl.pathname = baseUrl.pathname.replace(/\/+$/, "");
  const allowedOutputHosts = new Set([
    baseUrl.hostname.toLowerCase(),
    ...(env.AI_VIDEO_OUTPUT_HOSTS ?? "")
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean),
  ]);
  return { baseUrl, token, allowedOutputHosts };
}

async function workerFetch(
  config: WorkerConfiguration,
  path: string,
  init: RequestInit = {}
): Promise<unknown> {
  const url = new URL(
    path.replace(/^\/+/, ""),
    `${config.baseUrl.toString().replace(/\/+$/, "")}/`
  );
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${config.token}`);
  headers.set("Accept", "application/json");

  try {
    const response = await fetch(url, {
      ...init,
      headers,
      signal: AbortSignal.timeout(20_000),
      redirect: "error",
    });
    const declaredLength = Number(response.headers.get("content-length") ?? 0);
    if (declaredLength > 2 * 1024 * 1024) {
      throw new WorkerUnavailableError("Het antwoord van de video-worker is te groot.");
    }
    const text = await response.text();
    if (text.length > 2 * 1024 * 1024) {
      throw new WorkerUnavailableError("Het antwoord van de video-worker is te groot.");
    }
    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        throw new WorkerUnavailableError("De video-worker gaf een ongeldig antwoord.");
      }
    }
    if (!response.ok) {
      const status = response.status >= 500 ? 503 : response.status;
      throw new WorkerRequestError(
        status === 503
          ? "De video-worker kon het verzoek niet verwerken."
          : "De video-worker heeft het verzoek afgewezen.",
        status
      );
    }
    return payload;
  } catch (error) {
    if (error instanceof WorkerRequestError || error instanceof WorkerUnavailableError) throw error;
    throw new WorkerUnavailableError();
  }
}

export async function fetchWorkerCapabilities(
  config: WorkerConfiguration
): Promise<AIVideoModelCapabilities[]> {
  const payload = await workerFetch(config, "/v1/capabilities");
  const models = parseModelCapabilities(payload);
  if (!models) throw new WorkerUnavailableError("De worker-capabilitymetadata is ongeldig.");
  return models;
}

export async function createWorkerJob(
  config: WorkerConfiguration,
  ownerId: string,
  request: AIVideoGenerationRequest,
  idempotencyKey: string
): Promise<AIVideoJob> {
  const payload = await workerFetch(config, "/v1/jobs", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
      "X-Authenticated-User": ownerId,
    },
    body: JSON.stringify({ request }),
  });
  const job = parseWorkerJob(payload, config.allowedOutputHosts);
  if (!job) throw new WorkerUnavailableError("De worker heeft een ongeldige job teruggegeven.");
  return job;
}

export async function fetchWorkerJob(
  config: WorkerConfiguration,
  ownerId: string,
  jobId: string
): Promise<AIVideoJob> {
  const payload = await workerFetch(config, `/v1/jobs/${encodeURIComponent(jobId)}`, {
    headers: { "X-Authenticated-User": ownerId },
  });
  const job = parseWorkerJob(payload, config.allowedOutputHosts);
  if (!job) throw new WorkerUnavailableError("De worker heeft een ongeldige jobstatus teruggegeven.");
  return job;
}

export async function cancelWorkerJob(
  config: WorkerConfiguration,
  ownerId: string,
  jobId: string
): Promise<void> {
  await workerFetch(config, `/v1/jobs/${encodeURIComponent(jobId)}`, {
    method: "DELETE",
    headers: { "X-Authenticated-User": ownerId },
  });
}
