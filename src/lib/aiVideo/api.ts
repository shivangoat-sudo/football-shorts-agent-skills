import type { User } from "firebase/auth";
import type {
  AIVideoGenerationRequest,
  AIVideoJob,
  AIVideoModelCapabilities,
  AIVideoValidationIssue,
} from "./types";

export interface AIVideoApiStatus {
  authenticated: true;
  worker: {
    status: "unconfigured" | "ready";
    configured: boolean;
    available: boolean;
  };
  models: AIVideoModelCapabilities[];
  message?: string;
}

export class AIVideoApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly issues?: AIVideoValidationIssue[]
  ) {
    super(message);
    this.name = "AIVideoApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function authorizedFetch<T>(
  user: User,
  path: string,
  options: {
    method?: "GET" | "POST" | "DELETE";
    body?: unknown;
    idempotencyKey?: string;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const token = await user.getIdToken();
  const headers = new Headers({ Authorization: `Bearer ${token}` });
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  if (options.idempotencyKey) headers.set("Idempotency-Key", options.idempotencyKey);

  const response = await fetch(path, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
    cache: "no-store",
  });

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = isRecord(payload) && typeof payload.error === "string"
      ? payload.error
      : "De AI Video Studio API kon het verzoek niet verwerken.";
    const code = isRecord(payload) && typeof payload.code === "string" ? payload.code : undefined;
    const issues = isRecord(payload) && Array.isArray(payload.issues)
      ? payload.issues as AIVideoValidationIssue[]
      : undefined;
    throw new AIVideoApiError(message, response.status, code, issues);
  }
  return payload as T;
}

export async function fetchAIVideoApiStatus(
  user: User,
  signal?: AbortSignal
): Promise<AIVideoApiStatus> {
  const payload: unknown = await authorizedFetch(user, "/api/ai-video/status", { signal });
  if (
    !isRecord(payload) ||
    payload.authenticated !== true ||
    !isRecord(payload.worker) ||
    (payload.worker.status !== "unconfigured" && payload.worker.status !== "ready") ||
    typeof payload.worker.configured !== "boolean" ||
    typeof payload.worker.available !== "boolean" ||
    !Array.isArray(payload.models)
  ) {
    throw new AIVideoApiError("De API gaf een ongeldige status terug.", 502);
  }
  return payload as unknown as AIVideoApiStatus;
}

export async function createAIVideoJob(
  user: User,
  request: AIVideoGenerationRequest,
  idempotencyKey: string
): Promise<AIVideoJob> {
  const payload: unknown = await authorizedFetch(user, "/api/ai-video/jobs", {
    method: "POST",
    body: { request },
    idempotencyKey,
  });
  if (!isRecord(payload) || !isRecord(payload.job) || payload.job.contractVersion !== 1) {
    throw new AIVideoApiError("De API gaf geen geldige generatieopdracht terug.", 502);
  }
  return payload.job as unknown as AIVideoJob;
}

export async function fetchAIVideoJob(
  user: User,
  jobId: string,
  signal?: AbortSignal
): Promise<AIVideoJob> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(jobId)) {
    throw new AIVideoApiError("Ongeldig generatie-ID.", 400);
  }
  const payload: unknown = await authorizedFetch(
    user,
    `/api/ai-video/jobs/${encodeURIComponent(jobId)}`,
    { signal }
  );
  if (!isRecord(payload) || !isRecord(payload.job) || payload.job.contractVersion !== 1) {
    throw new AIVideoApiError("De API gaf geen geldige jobstatus terug.", 502);
  }
  return payload.job as unknown as AIVideoJob;
}

export async function cancelAIVideoJob(user: User, jobId: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(jobId)) {
    throw new AIVideoApiError("Ongeldig generatie-ID.", 400);
  }
  await authorizedFetch(user, `/api/ai-video/jobs/${encodeURIComponent(jobId)}`, {
    method: "DELETE",
  });
}

export function createAIVideoIdempotencyKey(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  throw new Error("Deze browser kan geen veilige idempotency-sleutel maken.");
}
