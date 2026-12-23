import crypto from "node:crypto";

export const ADMIN_SESSION_COOKIE_NAME = "signalatlas_admin_session";
export const DEFAULT_ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60;

const SESSION_KEY_DOMAIN = "signalatlas:admin-session-signing:v1";
const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export type AdminConfig = {
  loginSecret: string;
  apiToken: string;
  sessionSecret: string;
};

export type AdminAuthResult =
  | {
      ok: true;
      method: "bearer" | "session";
    }
  | {
      ok: false;
      status: "unauthenticated" | "misconfigured";
      httpStatus: 401 | 503;
      reason: string;
    };

export type AdminSessionCookieOptions = {
  name: string;
  httpOnly: true;
  sameSite: "lax";
  secure: boolean;
  path: "/";
  maxAge: number;
};

export type OriginValidationResult =
  | { ok: true; origin: string }
  | { ok: false; reason: string };

export type HeaderLike = {
  get(name: string): string | null;
};

type SessionPayload = {
  v: 1;
  sub: "admin";
  iat: number;
  exp: number;
};

/**
 * Distributed login rate-limiting plan (Vercel Serverless):
 * An in-memory per-process Map/counter does NOT provide reliable rate limiting
 * across Vercel serverless instances or cold starts. Production deployments
 * must enforce distributed rate limiting at the edge (Vercel WAF / Firewall
 * rate-limit rules on POST /admin) or via an external shared store (e.g.,
 * Upstash Redis / Vercel KV) implementing this interface.
 */
export interface AdminLoginRateLimiter {
  checkLimit(clientKey: string): Promise<{ allowed: boolean; retryAfterSeconds?: number }>;
}

function readNonEmptyEnv(env: NodeJS.ProcessEnv, key: string): string | null {
  const raw = env[key];
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function isDebugEndpointsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return readNonEmptyEnv(env, "DEBUG_ENDPOINTS_ENABLED") === "true";
}

export function getAdminConfig(env: NodeJS.ProcessEnv = process.env): AdminConfig | null {
  const loginSecret = readNonEmptyEnv(env, "ADMIN_LOGIN_SECRET");
  const apiToken = readNonEmptyEnv(env, "ADMIN_API_TOKEN");
  const sessionSecret = readNonEmptyEnv(env, "ADMIN_SESSION_SECRET");

  if (!loginSecret || !apiToken || !sessionSecret) {
    return null;
  }

  return {
    loginSecret,
    apiToken,
    sessionSecret,
  };
}

/**
 * Timing-safe string equality using fixed-length SHA-256 digests so differing
 * input lengths do not short-circuit timingSafeEqual.
 */
export function timingSafeEqualStrings(a: string, b: string): boolean {
  const digestA = crypto.createHash("sha256").update(a, "utf8").digest();
  const digestB = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

/**
 * Derives a dedicated session-signing key from ADMIN_SESSION_SECRET using a
 * domain-separated HMAC so the raw secret is never used directly as a key.
 */
function deriveSessionSigningKey(sessionSecret: string): Buffer {
  return crypto
    .createHmac("sha256", SESSION_KEY_DOMAIN)
    .update(sessionSecret, "utf8")
    .digest();
}

export function verifyAdminLoginSecret(
  candidate: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env
): AdminAuthResult {
  const loginSecret = readNonEmptyEnv(env, "ADMIN_LOGIN_SECRET");
  const sessionSecret = readNonEmptyEnv(env, "ADMIN_SESSION_SECRET");
  if (!loginSecret || !sessionSecret) {
    return {
      ok: false,
      status: "misconfigured",
      httpStatus: 503,
      reason: "Admin browser authentication is not configured.",
    };
  }

  if (typeof candidate !== "string" || candidate.length === 0) {
    return {
      ok: false,
      status: "unauthenticated",
      httpStatus: 401,
      reason: "Missing admin login secret.",
    };
  }

  if (!timingSafeEqualStrings(candidate, loginSecret)) {
    return {
      ok: false,
      status: "unauthenticated",
      httpStatus: 401,
      reason: "Invalid admin login secret.",
    };
  }

  return { ok: true, method: "session" };
}

export function verifyAdminBearerToken(
  authorizationHeader: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env
): AdminAuthResult {
  const apiToken = readNonEmptyEnv(env, "ADMIN_API_TOKEN");
  if (!apiToken) {
    return {
      ok: false,
      status: "misconfigured",
      httpStatus: 503,
      reason: "Admin API token is not configured.",
    };
  }

  if (!authorizationHeader) {
    return {
      ok: false,
      status: "unauthenticated",
      httpStatus: 401,
      reason: "Missing Authorization header.",
    };
  }

  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  if (!match || !match[1]) {
    return {
      ok: false,
      status: "unauthenticated",
      httpStatus: 401,
      reason: "Invalid Authorization header format.",
    };
  }

  if (!timingSafeEqualStrings(match[1], apiToken)) {
    return {
      ok: false,
      status: "unauthenticated",
      httpStatus: 401,
      reason: "Invalid bearer token.",
    };
  }

  return { ok: true, method: "bearer" };
}

export function createAdminSessionToken(
  options: {
    nowMs?: number;
    ttlSeconds?: number;
    env?: NodeJS.ProcessEnv;
  } = {}
): string | null {
  const env = options.env ?? process.env;
  const sessionSecret = readNonEmptyEnv(env, "ADMIN_SESSION_SECRET");
  if (!sessionSecret) {
    return null;
  }

  const nowMs = options.nowMs ?? Date.now();
  const ttlSeconds = options.ttlSeconds ?? DEFAULT_ADMIN_SESSION_TTL_SECONDS;
  const payload: SessionPayload = {
    v: 1,
    sub: "admin",
    iat: nowMs,
    exp: nowMs + ttlSeconds * 1000,
  };

  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signingKey = deriveSessionSigningKey(sessionSecret);
  const signatureB64 = crypto
    .createHmac("sha256", signingKey)
    .update(payloadB64, "utf8")
    .digest("base64url");

  return `${payloadB64}.${signatureB64}`;
}

export function verifyAdminSessionToken(
  token: string | null | undefined,
  options: {
    nowMs?: number;
    env?: NodeJS.ProcessEnv;
  } = {}
): AdminAuthResult {
  const env = options.env ?? process.env;
  const sessionSecret = readNonEmptyEnv(env, "ADMIN_SESSION_SECRET");
  if (!sessionSecret) {
    return {
      ok: false,
      status: "misconfigured",
      httpStatus: 503,
      reason: "Admin session secret is not configured.",
    };
  }

  if (typeof token !== "string" || token.length === 0) {
    return {
      ok: false,
      status: "unauthenticated",
      httpStatus: 401,
      reason: "Missing admin session cookie.",
    };
  }

  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return {
      ok: false,
      status: "unauthenticated",
      httpStatus: 401,
      reason: "Malformed admin session token.",
    };
  }

  const [payloadB64, providedSigB64] = parts;
  const signingKey = deriveSessionSigningKey(sessionSecret);
  const expectedSigB64 = crypto
    .createHmac("sha256", signingKey)
    .update(payloadB64, "utf8")
    .digest("base64url");

  if (!timingSafeEqualStrings(providedSigB64, expectedSigB64)) {
    return {
      ok: false,
      status: "unauthenticated",
      httpStatus: 401,
      reason: "Invalid admin session signature.",
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    return {
      ok: false,
      status: "unauthenticated",
      httpStatus: 401,
      reason: "Invalid admin session payload.",
    };
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    (parsed as SessionPayload).v !== 1 ||
    (parsed as SessionPayload).sub !== "admin" ||
    typeof (parsed as SessionPayload).iat !== "number" ||
    typeof (parsed as SessionPayload).exp !== "number" ||
    !Number.isFinite((parsed as SessionPayload).iat) ||
    !Number.isFinite((parsed as SessionPayload).exp)
  ) {
    return {
      ok: false,
      status: "unauthenticated",
      httpStatus: 401,
      reason: "Invalid admin session claims.",
    };
  }

  const nowMs = options.nowMs ?? Date.now();
  if (nowMs >= (parsed as SessionPayload).exp) {
    return {
      ok: false,
      status: "unauthenticated",
      httpStatus: 401,
      reason: "Admin session has expired.",
    };
  }

  return { ok: true, method: "session" };
}

export function getAdminSessionCookieOptions(
  options: {
    env?: NodeJS.ProcessEnv;
    maxAgeSeconds?: number;
  } = {}
): AdminSessionCookieOptions {
  const env = options.env ?? process.env;
  const isProduction = env.NODE_ENV === "production";
  return {
    name: ADMIN_SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction,
    path: "/",
    maxAge: options.maxAgeSeconds ?? DEFAULT_ADMIN_SESSION_TTL_SECONDS,
  };
}

export function parseCookieValue(
  cookieHeader: string | null | undefined,
  cookieName: string
): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = part.slice(0, eqIndex).trim();
    if (name === cookieName) {
      return decodeURIComponent(part.slice(eqIndex + 1).trim());
    }
  }
  return null;
}

function getVerifiedAllowedOrigins(env: NodeJS.ProcessEnv): Set<string> {
  const origins = new Set<string>();

  const explicit = readNonEmptyEnv(env, "ADMIN_ALLOWED_ORIGINS");
  if (explicit) {
    for (const raw of explicit.split(",")) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      try {
        origins.add(new URL(trimmed).origin.toLowerCase());
      } catch {
        // Ignore invalid entries; fail-closed by not adding them.
      }
    }
  }

  for (const vercelHostKey of [
    "VERCEL_URL",
    "VERCEL_BRANCH_URL",
    "VERCEL_PROJECT_PRODUCTION_URL",
  ]) {
    const hostVal = readNonEmptyEnv(env, vercelHostKey);
    if (hostVal) {
      const normalized = hostVal.replace(/^https?:\/\//i, "");
      origins.add(`https://${normalized}`.toLowerCase());
    }
  }

  return origins;
}

function isLocalLoopbackHost(hostHeader: string): boolean {
  const lower = hostHeader.toLowerCase();
  return (
    lower === "localhost" ||
    lower.startsWith("localhost:") ||
    lower === "127.0.0.1" ||
    lower.startsWith("127.0.0.1:") ||
    lower === "[::1]" ||
    lower.startsWith("[::1]:")
  );
}

/**
 * Validates same-origin evidence for cookie-authenticated mutations (CSRF protection).
 * Rejects forged X-Forwarded-Host mismatches and verifies Origin against server-known
 * allowed origins (ADMIN_ALLOWED_ORIGINS / Vercel env) or local loopback Host in dev.
 */
export function validateSameOriginRequest(
  headers: HeaderLike,
  env: NodeJS.ProcessEnv = process.env
): OriginValidationResult {
  const secFetchSite = headers.get("sec-fetch-site")?.toLowerCase().trim();
  if (secFetchSite === "cross-site") {
    return { ok: false, reason: "Cross-site request rejected by Sec-Fetch-Site." };
  }

  const hostHeader = headers.get("host")?.trim();
  if (!hostHeader) {
    return { ok: false, reason: "Missing Host header." };
  }

  const forwardedHost = headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (forwardedHost && forwardedHost.toLowerCase() !== hostHeader.toLowerCase()) {
    return {
      ok: false,
      reason: `Mismatched X-Forwarded-Host "${forwardedHost}" and Host "${hostHeader}".`,
    };
  }

  const originHeader = headers.get("origin")?.trim();
  const refererHeader = headers.get("referer")?.trim();
  const sourceHeader = originHeader || refererHeader;

  if (!sourceHeader) {
    return { ok: false, reason: "Missing Origin and Referer headers." };
  }

  let parsedSource: URL;
  try {
    parsedSource = new URL(sourceHeader);
  } catch {
    return { ok: false, reason: "Malformed Origin or Referer URL." };
  }

  if (parsedSource.protocol !== "http:" && parsedSource.protocol !== "https:") {
    return { ok: false, reason: "Unsupported request origin protocol." };
  }

  const normalizedOrigin = parsedSource.origin.toLowerCase();
  const allowedOrigins = getVerifiedAllowedOrigins(env);

  if (allowedOrigins.size > 0) {
    if (allowedOrigins.has(normalizedOrigin)) {
      return { ok: true, origin: parsedSource.origin };
    }
    if (env.NODE_ENV !== "production" && isLocalLoopbackHost(parsedSource.host) && parsedSource.host.toLowerCase() === hostHeader.toLowerCase()) {
      return { ok: true, origin: parsedSource.origin };
    }
    return {
      ok: false,
      reason: `Origin "${parsedSource.origin}" is not in verified allowed origins.`,
    };
  }

  if (parsedSource.host.toLowerCase() !== hostHeader.toLowerCase()) {
    return {
      ok: false,
      reason: `Origin host "${parsedSource.host}" does not match Host "${hostHeader}".`,
    };
  }

  return { ok: true, origin: parsedSource.origin };
}

export function authorizeAdminHttpRequest(
  headers: HeaderLike,
  method: string,
  env: NodeJS.ProcessEnv = process.env
): AdminAuthResult {
  const authHeader = headers.get("authorization");
  if (authHeader) {
    return verifyAdminBearerToken(authHeader, env);
  }

  const sessionToken = parseCookieValue(
    headers.get("cookie"),
    ADMIN_SESSION_COOKIE_NAME
  );
  const sessionResult = verifyAdminSessionToken(sessionToken, { env });
  if (!sessionResult.ok) {
    // If neither API token nor session secret is configured, report misconfigured (503).
    if (
      !readNonEmptyEnv(env, "ADMIN_API_TOKEN") &&
      !readNonEmptyEnv(env, "ADMIN_SESSION_SECRET")
    ) {
      return {
        ok: false,
        status: "misconfigured",
        httpStatus: 503,
        reason: "Admin authentication is not configured.",
      };
    }
    return sessionResult;
  }

  if (MUTATION_METHODS.has(method.toUpperCase())) {
    const originCheck = validateSameOriginRequest(headers, env);
    if (!originCheck.ok) {
      return {
        ok: false,
        status: "unauthenticated",
        httpStatus: 401,
        reason: originCheck.reason,
      };
    }
  }

  return sessionResult;
}
