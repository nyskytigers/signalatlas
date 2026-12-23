import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  ADMIN_SESSION_COOKIE_NAME,
  authorizeAdminHttpRequest,
  createAdminSessionToken,
  getAdminConfig,
  getAdminSessionCookieOptions,
  isDebugEndpointsEnabled,
  timingSafeEqualStrings,
  validateSameOriginRequest,
  verifyAdminBearerToken,
  verifyAdminLoginSecret,
  verifyAdminSessionToken,
} from "../lib/auth/admin";

type TestFn = () => void | Promise<void>;
const tests: Array<{ name: string; fn: TestFn }> = [];

function test(name: string, fn: TestFn) {
  tests.push({ name, fn });
}

function makeTestEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test",
    ADMIN_LOGIN_SECRET: "browser-login-secret-example",
    ADMIN_API_TOKEN: "api-bearer-token-example",
    ADMIN_SESSION_SECRET: "session-signing-secret-example",
    ...overrides,
  };
}

test("missing or empty configuration fails closed as misconfigured (503)", () => {
  const emptyEnv: NodeJS.ProcessEnv = { NODE_ENV: "test" };
  assert.equal(getAdminConfig(emptyEnv), null);

  const loginRes = verifyAdminLoginSecret("anything", emptyEnv);
  assert.equal(loginRes.ok, false);
  if (!loginRes.ok) {
    assert.equal(loginRes.status, "misconfigured");
    assert.equal(loginRes.httpStatus, 503);
  }

  const bearerRes = verifyAdminBearerToken("Bearer anything", emptyEnv);
  assert.equal(bearerRes.ok, false);
  if (!bearerRes.ok) {
    assert.equal(bearerRes.status, "misconfigured");
    assert.equal(bearerRes.httpStatus, 503);
  }

  const whitespaceEnv = makeTestEnv({ ADMIN_API_TOKEN: "   " });
  const wsRes = verifyAdminBearerToken("Bearer    ", whitespaceEnv);
  assert.equal(wsRes.ok, false);
  if (!wsRes.ok) {
    assert.equal(wsRes.status, "misconfigured");
    assert.equal(wsRes.httpStatus, 503);
  }

  assert.equal(createAdminSessionToken({ env: emptyEnv }), null);
});

test("invalid credentials return unauthenticated (401)", () => {
  const env = makeTestEnv();

  const badLogin = verifyAdminLoginSecret("wrong-password", env);
  assert.equal(badLogin.ok, false);
  if (!badLogin.ok) {
    assert.equal(badLogin.status, "unauthenticated");
    assert.equal(badLogin.httpStatus, 401);
  }

  const emptyLogin = verifyAdminLoginSecret("", env);
  assert.equal(emptyLogin.ok, false);
  if (!emptyLogin.ok) {
    assert.equal(emptyLogin.status, "unauthenticated");
    assert.equal(emptyLogin.httpStatus, 401);
  }

  const missingBearer = verifyAdminBearerToken(null, env);
  assert.equal(missingBearer.ok, false);
  if (!missingBearer.ok) {
    assert.equal(missingBearer.status, "unauthenticated");
    assert.equal(missingBearer.httpStatus, 401);
  }

  const nonBearer = verifyAdminBearerToken("Basic dXNlcjpwYXNz", env);
  assert.equal(nonBearer.ok, false);
  if (!nonBearer.ok) {
    assert.equal(nonBearer.status, "unauthenticated");
    assert.equal(nonBearer.httpStatus, 401);
  }

  const wrongBearer = verifyAdminBearerToken("Bearer wrong-token", env);
  assert.equal(wrongBearer.ok, false);
  if (!wrongBearer.ok) {
    assert.equal(wrongBearer.status, "unauthenticated");
    assert.equal(wrongBearer.httpStatus, 401);
  }
});

test("correct credentials authenticate via respective mechanisms", () => {
  const env = makeTestEnv();

  const loginRes = verifyAdminLoginSecret("browser-login-secret-example", env);
  assert.deepEqual(loginRes, { ok: true, method: "session" });

  const bearerRes = verifyAdminBearerToken("Bearer api-bearer-token-example", env);
  assert.deepEqual(bearerRes, { ok: true, method: "bearer" });
});

test("timingSafeEqualStrings handles equal, differing, and different-length strings", () => {
  assert.equal(timingSafeEqualStrings("abc", "abc"), true);
  assert.equal(timingSafeEqualStrings("abc", "abd"), false);
  assert.equal(timingSafeEqualStrings("short", "much-longer-string"), false);
  assert.equal(timingSafeEqualStrings("", ""), true);
});

test("key separation prevents cross-use of login, API, and session secrets", () => {
  const env = makeTestEnv();

  // API token cannot be used as browser login secret
  const apiAsLogin = verifyAdminLoginSecret("api-bearer-token-example", env);
  assert.equal(apiAsLogin.ok, false);

  // Browser login secret cannot be used as API bearer token
  const loginAsApi = verifyAdminBearerToken("Bearer browser-login-secret-example", env);
  assert.equal(loginAsApi.ok, false);

  // Session secret cannot be used as login or API bearer token
  assert.equal(verifyAdminLoginSecret("session-signing-secret-example", env).ok, false);
  assert.equal(
    verifyAdminBearerToken("Bearer session-signing-secret-example", env).ok,
    false
  );

  // A token signed directly with raw ADMIN_SESSION_SECRET (without domain separation) is rejected
  const payloadB64 = Buffer.from(
    JSON.stringify({ v: 1, sub: "admin", iat: 1000, exp: 9999999999999 }),
    "utf8"
  ).toString("base64url");
  const rawSignedSig = crypto
    .createHmac("sha256", "session-signing-secret-example")
    .update(payloadB64, "utf8")
    .digest("base64url");
  const rawSignedResult = verifyAdminSessionToken(`${payloadB64}.${rawSignedSig}`, {
    nowMs: 2000,
    env,
  });
  assert.equal(rawSignedResult.ok, false);
  if (!rawSignedResult.ok) {
    assert.equal(rawSignedResult.status, "unauthenticated");
  }
});

test("signed session token verifies within TTL and rejects expiration and tampering", () => {
  const env = makeTestEnv();
  const issuedAt = 1_700_000_000_000;
  const token = createAdminSessionToken({
    nowMs: issuedAt,
    ttlSeconds: 60,
    env,
  });
  assert.ok(token);

  const valid = verifyAdminSessionToken(token, {
    nowMs: issuedAt + 30_000,
    env,
  });
  assert.deepEqual(valid, { ok: true, method: "session" });

  // Expired at exact boundary and beyond
  const expired = verifyAdminSessionToken(token, {
    nowMs: issuedAt + 60_000,
    env,
  });
  assert.equal(expired.ok, false);
  if (!expired.ok) {
    assert.equal(expired.status, "unauthenticated");
    assert.equal(expired.httpStatus, 401);
  }

  // Tampered payload
  const [, sig] = token.split(".");
  const tamperedPayload = Buffer.from(
    JSON.stringify({ v: 1, sub: "admin", iat: issuedAt, exp: issuedAt + 999_999_999 }),
    "utf8"
  ).toString("base64url");
  const tampered = verifyAdminSessionToken(`${tamperedPayload}.${sig}`, {
    nowMs: issuedAt + 1000,
    env,
  });
  assert.equal(tampered.ok, false);

  // Malformed token
  assert.equal(verifyAdminSessionToken("not-a-valid-token", { env }).ok, false);
});

test("session cookie attributes enforce HttpOnly, SameSite=Lax, and Secure in production", () => {
  const prodOpts = getAdminSessionCookieOptions({
    env: { NODE_ENV: "production" },
  });
  assert.equal(prodOpts.name, ADMIN_SESSION_COOKIE_NAME);
  assert.equal(prodOpts.httpOnly, true);
  assert.equal(prodOpts.sameSite, "lax");
  assert.equal(prodOpts.secure, true);
  assert.equal(prodOpts.path, "/");

  const devOpts = getAdminSessionCookieOptions({
    env: { NODE_ENV: "development" },
  });
  assert.equal(devOpts.secure, false);
  assert.equal(devOpts.httpOnly, true);
});

test("CSRF origin validation accepts same-origin and rejects cross-origin or missing headers", () => {
  const makeHeaders = (map: Record<string, string>) => ({
    get(name: string) {
      return map[name.toLowerCase()] ?? null;
    },
  });

  // Valid Origin matching Host
  assert.deepEqual(
    validateSameOriginRequest(
      makeHeaders({
        host: "signalatlas.example.com",
        origin: "https://signalatlas.example.com",
        "sec-fetch-site": "same-origin",
      })
    ),
    { ok: true, origin: "https://signalatlas.example.com" }
  );

  // Valid Referer fallback matching Host
  assert.equal(
    validateSameOriginRequest(
      makeHeaders({
        host: "preview.signalatlas.vercel.app",
        referer: "https://preview.signalatlas.vercel.app/admin",
      })
    ).ok,
    true
  );

  // Reject cross-site Sec-Fetch-Site
  assert.equal(
    validateSameOriginRequest(
      makeHeaders({
        host: "signalatlas.example.com",
        origin: "https://signalatlas.example.com",
        "sec-fetch-site": "cross-site",
      })
    ).ok,
    false
  );

  // Reject mismatched Origin
  assert.equal(
    validateSameOriginRequest(
      makeHeaders({
        host: "signalatlas.example.com",
        origin: "https://evil.example.net",
      })
    ).ok,
    false
  );

  // Reject missing Origin and Referer
  assert.equal(
    validateSameOriginRequest(
      makeHeaders({
        host: "signalatlas.example.com",
      })
    ).ok,
    false
  );

  // Reject malformed Origin
  assert.equal(
    validateSameOriginRequest(
      makeHeaders({
        host: "signalatlas.example.com",
        origin: "not a valid url",
      })
    ).ok,
    false
  );

  // Reject forged X-Forwarded-Host header mismatch
  assert.equal(
    validateSameOriginRequest(
      makeHeaders({
        host: "signalatlas.example.com",
        "x-forwarded-host": "evil.example.net",
        origin: "https://evil.example.net",
      })
    ).ok,
    false
  );

  // Reject spoofed Host when VERCEL_URL / ADMIN_ALLOWED_ORIGINS restricts allowed origins
  assert.equal(
    validateSameOriginRequest(
      makeHeaders({
        host: "evil.example.net",
        origin: "https://evil.example.net",
      }),
      { NODE_ENV: "production", VERCEL_URL: "signalatlas-preview.vercel.app" }
    ).ok,
    false
  );

  // Accept verified VERCEL_URL origin
  assert.equal(
    validateSameOriginRequest(
      makeHeaders({
        host: "signalatlas-preview.vercel.app",
        origin: "https://signalatlas-preview.vercel.app",
      }),
      { NODE_ENV: "production", VERCEL_URL: "signalatlas-preview.vercel.app" }
    ).ok,
    true
  );
});

test("authorizeAdminHttpRequest enforces bearer, session, CSRF on mutations, and misconfigured 503", () => {
  const makeHeaders = (map: Record<string, string>) => ({
    get(name: string) {
      return map[name.toLowerCase()] ?? null;
    },
  });

  const env = makeTestEnv();
  const validToken = createAdminSessionToken({ env });
  assert.ok(validToken);

  // Misconfigured when no secrets set
  const misconfigured = authorizeAdminHttpRequest(makeHeaders({ host: "localhost:3000" }), "POST", {
    NODE_ENV: "test",
  });
  assert.equal(misconfigured.ok, false);
  if (!misconfigured.ok) {
    assert.equal(misconfigured.status, "misconfigured");
    assert.equal(misconfigured.httpStatus, 503);
  }

  // Unauthenticated when no cookie/header
  const unauth = authorizeAdminHttpRequest(makeHeaders({ host: "localhost:3000" }), "GET", env);
  assert.equal(unauth.ok, false);
  if (!unauth.ok) {
    assert.equal(unauth.status, "unauthenticated");
    assert.equal(unauth.httpStatus, 401);
  }

  // Valid bearer token works on POST without Origin
  const bearerOk = authorizeAdminHttpRequest(
    makeHeaders({ authorization: "Bearer api-bearer-token-example" }),
    "POST",
    env
  );
  assert.deepEqual(bearerOk, { ok: true, method: "bearer" });

  // Valid session cookie works on GET without Origin
  const sessionGetOk = authorizeAdminHttpRequest(
    makeHeaders({ cookie: `${ADMIN_SESSION_COOKIE_NAME}=${encodeURIComponent(validToken)}` }),
    "GET",
    env
  );
  assert.deepEqual(sessionGetOk, { ok: true, method: "session" });

  // Valid session cookie on POST requires same-origin
  const sessionPostCrossOrigin = authorizeAdminHttpRequest(
    makeHeaders({
      host: "localhost:3000",
      origin: "https://evil.example.com",
      cookie: `${ADMIN_SESSION_COOKIE_NAME}=${encodeURIComponent(validToken)}`,
    }),
    "POST",
    env
  );
  assert.equal(sessionPostCrossOrigin.ok, false);

  const sessionPostSameOrigin = authorizeAdminHttpRequest(
    makeHeaders({
      host: "localhost:3000",
      origin: "http://localhost:3000",
      cookie: `${ADMIN_SESSION_COOKIE_NAME}=${encodeURIComponent(validToken)}`,
    }),
    "POST",
    env
  );
  assert.deepEqual(sessionPostSameOrigin, { ok: true, method: "session" });
});

test("debug endpoints are disabled by default and all privileged routes/actions invoke guards", () => {
  assert.equal(isDebugEndpointsEnabled({ NODE_ENV: "production" }), false);
  assert.equal(isDebugEndpointsEnabled({ NODE_ENV: "test", DEBUG_ENDPOINTS_ENABLED: "false" }), false);
  assert.equal(isDebugEndpointsEnabled({ NODE_ENV: "test", DEBUG_ENDPOINTS_ENABLED: "true" }), true);

  const repoRoot = path.resolve(__dirname, "..");
  const adminRoutes = [
    "app/api/admin/route.ts",
    "app/api/ingest/route.ts",
    "app/api/ingest/all/route.ts",
    "app/api/ingest/arxiv/route.ts",
    "app/api/ingest/github/route.ts",
    "app/api/ingest/rss/route.ts",
    "app/api/ingest/web/route.ts",
    "app/api/ingest/youtube/route.ts",
  ];
  for (const rel of adminRoutes) {
    const src = fs.readFileSync(path.join(repoRoot, rel), "utf8");
    assert.equal(src.includes("requireAdminApiAuth(request)"), true, `${rel} missing requireAdminApiAuth`);
  }

  for (const rel of [
    "app/api/debug/db/route.ts",
    "app/api/debug/db-state/route.ts",
    "app/api/debug/items/route.ts",
  ]) {
    const src = fs.readFileSync(path.join(repoRoot, rel), "utf8");
    assert.equal(src.includes("requireDebugApiAuth(request)"), true, `${rel} missing requireDebugApiAuth`);
  }

  const actionsSrc = fs.readFileSync(path.join(repoRoot, "app/admin/actions.ts"), "utf8");
  assert.equal(actionsSrc.includes("await requireAdminServerAction()"), true);

  const adminPageSrc = fs.readFileSync(path.join(repoRoot, "app/admin/page.tsx"), "utf8");
  assert.equal(adminPageSrc.includes('export const dynamic = "force-dynamic"'), true);
  assert.equal(adminPageSrc.includes("isAdminSessionAuthenticated()"), true);

  const trendingPageSrc = fs.readFileSync(path.join(repoRoot, "app/trending/page.tsx"), "utf8");
  assert.equal(trendingPageSrc.includes('export const dynamic = "force-dynamic"'), true);
});

async function run() {
  let failed = 0;
  for (const item of tests) {
    try {
      await item.fn();
      console.log(`PASS ${item.name}`);
    } catch (error) {
      failed += 1;
      console.error(`FAIL ${item.name}`);
      console.error(error);
    }
  }
  console.log(`Completed ${tests.length - failed}/${tests.length} tests.`);
  if (failed > 0) {
    process.exit(1);
  }
}

void run();
