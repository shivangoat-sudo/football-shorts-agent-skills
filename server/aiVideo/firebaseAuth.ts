import { createVerify, X509Certificate } from "node:crypto";

const CERT_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

export interface FirebaseTokenClaims {
  aud?: unknown;
  auth_time?: unknown;
  exp?: unknown;
  iat?: unknown;
  iss?: unknown;
  sub?: unknown;
  [key: string]: unknown;
}

let certificateCache: Record<string, string> | null = null;
let certificateCacheExpiresAt = 0;
let certificateFetch: Promise<Record<string, string>> | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function decodeSegment(segment: string): Record<string, unknown> {
  const decoded = Buffer.from(segment, "base64url").toString("utf8");
  const parsed: unknown = JSON.parse(decoded);
  if (!isRecord(parsed)) throw new Error("Invalid token segment");
  return parsed;
}

export function validateFirebaseTokenClaims(
  claims: FirebaseTokenClaims,
  projectId: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): void {
  if (
    claims.aud !== projectId ||
    claims.iss !== `https://securetoken.google.com/${projectId}`
  ) throw new Error("Invalid Firebase token audience or issuer");

  if (typeof claims.sub !== "string" || claims.sub.length === 0 || claims.sub.length > 128) {
    throw new Error("Invalid Firebase token subject");
  }
  if (
    typeof claims.exp !== "number" ||
    typeof claims.iat !== "number" ||
    typeof claims.auth_time !== "number" ||
    !Number.isFinite(claims.exp) ||
    !Number.isFinite(claims.iat) ||
    !Number.isFinite(claims.auth_time)
  ) throw new Error("Firebase token timestamps are missing");

  if (claims.exp <= nowSeconds) throw new Error("Firebase token has expired");
  if (claims.iat > nowSeconds + 60 || claims.auth_time > nowSeconds + 60) {
    throw new Error("Firebase token timestamp is in the future");
  }
  if (claims.exp - claims.iat > 3600 + 60 || claims.iat <= 0 || claims.auth_time <= 0) {
    throw new Error("Firebase token lifetime is invalid");
  }
}

async function getSigningCertificates(): Promise<Record<string, string>> {
  if (certificateCache && Date.now() < certificateCacheExpiresAt) return certificateCache;
  if (certificateFetch) return certificateFetch;

  certificateFetch = (async () => {
    const response = await fetch(CERT_URL, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("Firebase signing certificates unavailable");

    const parsed: unknown = await response.json();
    if (!isRecord(parsed)) throw new Error("Invalid Firebase certificate response");
    const certificates: Record<string, string> = {};
    for (const [kid, value] of Object.entries(parsed)) {
      if (typeof value === "string" && value.includes("BEGIN CERTIFICATE")) {
        certificates[kid] = value;
      }
    }
    if (Object.keys(certificates).length === 0) {
      throw new Error("No Firebase signing certificates were returned");
    }

    const cacheControl = response.headers.get("cache-control") ?? "";
    const maxAge = Number(cacheControl.match(/max-age=(\d+)/i)?.[1] ?? 300);
    certificateCache = certificates;
    certificateCacheExpiresAt = Date.now() + Math.max(60, Math.min(maxAge, 3600)) * 1000;
    return certificates;
  })();

  try {
    return await certificateFetch;
  } finally {
    certificateFetch = null;
  }
}

export async function verifyFirebaseIdToken(
  token: string,
  projectId: string
): Promise<{ uid: string; claims: FirebaseTokenClaims }> {
  if (!token || token.length > 12_000) throw new Error("Invalid Firebase ID token");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Invalid Firebase ID token");

  const header = decodeSegment(parts[0]);
  const claims = decodeSegment(parts[1]) as FirebaseTokenClaims;
  if (header.alg !== "RS256" || typeof header.kid !== "string") {
    throw new Error("Unsupported Firebase token signature");
  }

  validateFirebaseTokenClaims(claims, projectId);
  const certificates = await getSigningCertificates();
  const certificate = certificates[header.kid];
  if (!certificate) throw new Error("Unknown Firebase token signing key");

  const verifier = createVerify("RSA-SHA256");
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const validSignature = verifier.verify(
    new X509Certificate(certificate).publicKey,
    Buffer.from(parts[2], "base64url")
  );
  if (!validSignature) throw new Error("Invalid Firebase token signature");

  return { uid: claims.sub as string, claims };
}

export function readBearerToken(authorization: string | undefined): string | null {
  if (!authorization) return null;
  const match = authorization.match(/^Bearer\s+([^\s]+)$/i);
  return match?.[1] ?? null;
}
