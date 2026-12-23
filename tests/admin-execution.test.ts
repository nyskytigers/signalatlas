import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { ADMIN_SESSION_COOKIE_NAME, createAdminSessionToken } from "../lib/auth/admin";

type TestFn = () => void | Promise<void>;
const tests: Array<{ name: string; fn: TestFn }> = [];

function test(name: string, fn: TestFn) {
  tests.push({ name, fn });
}

const REPO_ROOT = path.resolve(__dirname, "..");

type MockRuntimeState = {
  dbCalls: number;
  ingestCalls: Record<string, number>;
  cookieStore: Map<string, { value: string; options?: Record<string, unknown> }>;
  requestHeaders: Map<string, string>;
  revalidatedPaths: string[];
};

function createMockRuntime(): MockRuntimeState {
  return {
    dbCalls: 0,
    ingestCalls: { rss: 0, arxiv: 0, github: 0, youtube: 0, web: 0 },
    cookieStore: new Map(),
    requestHeaders: new Map([
      ["host", "localhost:3000"],
      ["origin", "http://localhost:3000"],
    ]),
    revalidatedPaths: [],
  };
}

type ModuleLoader = {
  _load: (request: string, parent: unknown, isMain: boolean) => unknown;
};

const loadLocalModule = Module.createRequire(__filename);

let activeState: MockRuntimeState = createMockRuntime();

function withMockedNextModules<T>(state: MockRuntimeState, fn: () => Promise<T>): Promise<T> {
  activeState = state;
  const modApi = Module as unknown as ModuleLoader;
  const originalLoad = modApi._load;

  modApi._load = function (
    request: string,
    parent: unknown,
    isMain: boolean
  ) {
    if (request === "next/server") {
      return {
        NextResponse: {
          json(body: unknown, init?: { status?: number }) {
            return {
              status: init?.status ?? 200,
              async json() {
                return body;
              },
            };
          },
        },
      };
    }

    if (request === "next/headers") {
      return {
        async cookies() {
          return {
            get(name: string) {
              const entry = activeState.cookieStore.get(name);
              return entry ? { name, value: entry.value } : undefined;
            },
            set(name: string, value: string, options?: Record<string, unknown>) {
              activeState.cookieStore.set(name, { value, options });
            },
            delete(name: string) {
              activeState.cookieStore.delete(name);
            },
          };
        },
        async headers() {
          return {
            get(name: string) {
              return activeState.requestHeaders.get(name.toLowerCase()) ?? null;
            },
          };
        },
      };
    }

    if (request === "next/cache") {
      return {
        revalidatePath(p: string) {
          activeState.revalidatedPaths.push(p);
        },
      };
    }

    if (request === "@/db/prisma") {
      const countFn = async () => {
        activeState.dbCalls += 1;
        return 3;
      };
      return {
        prisma: {
          lab: { count: countFn },
          source: { count: countFn },
          item: {
            count: countFn,
            findMany: async () => {
              activeState.dbCalls += 1;
              return [];
            },
          },
          ingestRun: {
            findFirst: async () => {
              activeState.dbCalls += 1;
              return null;
            },
          },
        },
      };
    }

    if (request === "@/lib/ingest/runRssIngest") {
      return {
        runRssIngest: async () => {
          activeState.ingestCalls.rss += 1;
          return { ok: true, source: "rss" };
        },
      };
    }
    if (request === "@/lib/ingest/runArxivIngest") {
      return {
        runArxivIngest: async () => {
          activeState.ingestCalls.arxiv += 1;
          return { ok: true, source: "arxiv" };
        },
      };
    }
    if (request === "@/lib/ingest/runGithubIngest") {
      return {
        runGithubIngest: async () => {
          activeState.ingestCalls.github += 1;
          return { ok: true, source: "github" };
        },
      };
    }
    if (request === "@/lib/ingest/runYoutubeIngest") {
      return {
        runYoutubeIngest: async () => {
          activeState.ingestCalls.youtube += 1;
          return { ok: true, source: "youtube" };
        },
      };
    }
    if (request === "@/lib/ingest/runWebIngest") {
      return {
        runWebIngest: async () => {
          activeState.ingestCalls.web += 1;
          return { ok: true, source: "web" };
        },
      };
    }

    const resolvedRequest = request.startsWith("@/")
      ? path.join(REPO_ROOT, request.slice(2))
      : request;

    return originalLoad.call(this, resolvedRequest, parent, isMain);
  };

  return fn().finally(() => {
    modApi._load = originalLoad;
  });
}

function makeRequest(
  method: string,
  headersMap: Record<string, string> = {}
): Request {
  const normalized = new Map<string, string>();
  for (const [k, v] of Object.entries(headersMap)) {
    normalized.set(k.toLowerCase(), v);
  }
  return {
    method,
    headers: {
      get(name: string) {
        return normalized.get(name.toLowerCase()) ?? null;
      },
    },
  } as unknown as Request;
}

function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void>): Promise<void> {
  const prev: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return fn().finally(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
}

const TEST_SECRETS = {
  NODE_ENV: "test",
  ADMIN_LOGIN_SECRET: "login-secret-unit-test",
  ADMIN_API_TOKEN: "api-token-unit-test",
  ADMIN_SESSION_SECRET: "session-secret-unit-test",
  DEBUG_ENDPOINTS_ENABLED: undefined,
  DATABASE_URL: "postgresql://user:super_secret_pw@127.0.0.1:55432/signalatlas_test",
};

test("API /api/admin enforces 503 misconfigured, 401 unauthenticated, and 200 bearer without leaking secrets", async () => {
  const state = createMockRuntime();
  await withMockedNextModules(state, async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const adminRoute = require(path.join(REPO_ROOT, "app/api/admin/route.ts")) as {
      GET: (req: Request) => Promise<{ status: number; json: () => Promise<Record<string, unknown>> }>;
    };

    await withEnv({ ...TEST_SECRETS, ADMIN_API_TOKEN: undefined, ADMIN_SESSION_SECRET: undefined }, async () => {
      const res = await adminRoute.GET(makeRequest("GET"));
      assert.equal(res.status, 503);
      assert.equal(state.dbCalls, 0);
    });

    await withEnv(TEST_SECRETS, async () => {
      const unauth = await adminRoute.GET(makeRequest("GET"));
      assert.equal(unauth.status, 401);
      const body = await unauth.json();
      assert.equal(JSON.stringify(body).includes("api-token-unit-test"), false);
      assert.equal(state.dbCalls, 0);

      const auth = await adminRoute.GET(
        makeRequest("GET", { authorization: "Bearer api-token-unit-test" })
      );
      assert.equal(auth.status, 200);
      assert.ok(state.dbCalls > 0);
    });
  });
});

test("All /api/ingest* routes reject unauthenticated, forged cookie, cross-origin, and forged X-Forwarded-Host before ingest", async () => {
  const state = createMockRuntime();
  await withMockedNextModules(state, async () => {
    const ingestRoutes = [
      "app/api/ingest/route.ts",
      "app/api/ingest/all/route.ts",
      "app/api/ingest/rss/route.ts",
      "app/api/ingest/arxiv/route.ts",
      "app/api/ingest/github/route.ts",
      "app/api/ingest/web/route.ts",
      "app/api/ingest/youtube/route.ts",
    ].map((rel) => ({
      rel,
      mod: loadLocalModule(path.join(REPO_ROOT, rel)) as {
        POST: (req: Request) => Promise<{ status: number; json: () => Promise<unknown> }>;
      },
    }));

    await withEnv(TEST_SECRETS, async () => {
      const validCookie = createAdminSessionToken();
      assert.ok(validCookie);

      for (const { rel, mod } of ingestRoutes) {
        const noAuth = await mod.POST(makeRequest("POST"));
        assert.equal(noAuth.status, 401, `${rel} should reject missing auth`);

        const forgedCookie = await mod.POST(
          makeRequest("POST", {
            host: "localhost:3000",
            origin: "http://localhost:3000",
            cookie: `${ADMIN_SESSION_COOKIE_NAME}=forged.signature`,
          })
        );
        assert.equal(forgedCookie.status, 401, `${rel} should reject forged cookie`);

        const crossOrigin = await mod.POST(
          makeRequest("POST", {
            host: "localhost:3000",
            origin: "https://evil.example.com",
            cookie: `${ADMIN_SESSION_COOKIE_NAME}=${encodeURIComponent(validCookie)}`,
          })
        );
        assert.equal(crossOrigin.status, 401, `${rel} should reject cross-origin cookie POST`);

        const forgedProxy = await mod.POST(
          makeRequest("POST", {
            host: "localhost:3000",
            "x-forwarded-host": "evil.example.com",
            origin: "https://evil.example.com",
            cookie: `${ADMIN_SESSION_COOKIE_NAME}=${encodeURIComponent(validCookie)}`,
          })
        );
        assert.equal(forgedProxy.status, 401, `${rel} should reject forged X-Forwarded-Host`);
      }

      // Zero ingest functions called across all rejected attempts
      assert.deepEqual(state.ingestCalls, { rss: 0, arxiv: 0, github: 0, youtube: 0, web: 0 });

      // Valid Bearer token succeeds on /api/ingest/rss
      const rssMod = ingestRoutes.find((r) => r.rel.endsWith("rss/route.ts"))!.mod;
      const okRes = await rssMod.POST(
        makeRequest("POST", { authorization: "Bearer api-token-unit-test" })
      );
      assert.equal(okRes.status, 200);
      assert.equal(state.ingestCalls.rss, 1);
    });
  });
});

test("All /api/debug/* routes are disabled by default (404) and omit databaseUrl in production", async () => {
  const state = createMockRuntime();
  await withMockedNextModules(state, async () => {
    const debugRoutes = [
      "app/api/debug/db/route.ts",
      "app/api/debug/db-state/route.ts",
      "app/api/debug/items/route.ts",
    ].map((rel) => ({
      rel,
      mod: loadLocalModule(path.join(REPO_ROOT, rel)) as {
        GET: (req: Request) => Promise<{ status: number; json: () => Promise<Record<string, unknown>> }>;
      },
    }));

    await withEnv(TEST_SECRETS, async () => {
      for (const { rel, mod } of debugRoutes) {
        const disabled = await mod.GET(
          makeRequest("GET", { authorization: "Bearer api-token-unit-test" })
        );
        assert.equal(disabled.status, 404, `${rel} should return 404 when disabled`);
      }
      assert.equal(state.dbCalls, 0);
    });

    await withEnv({ ...TEST_SECRETS, DEBUG_ENDPOINTS_ENABLED: "true", NODE_ENV: "production" }, async () => {
      for (const { rel, mod } of debugRoutes) {
        const unauth = await mod.GET(makeRequest("GET"));
        assert.equal(unauth.status, 401, `${rel} should return 401 when unauthenticated`);

        const authProd = await mod.GET(
          makeRequest("GET", { authorization: "Bearer api-token-unit-test" })
        );
        assert.equal(authProd.status, 200, `${rel} should succeed for authorized bearer`);
        const body = await authProd.json();
        assert.equal("databaseUrl" in body, false, `${rel} must omit databaseUrl in production`);
        assert.equal(JSON.stringify(body).includes("super_secret_pw"), false);
      }
    });
  });
});

test("Server Actions enforce session lifecycle, CSRF origin checks, and block unauthorized ingest", async () => {
  const state = createMockRuntime();
  await withMockedNextModules(state, async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const actions = require(path.join(REPO_ROOT, "app/admin/actions.ts")) as {
      loginAdminAction: (prev: { error: string | null }, fd: FormData) => Promise<{ error: string | null }>;
      logoutAdminAction: () => Promise<void>;
      runIngestAction: (kind: string) => Promise<void>;
    };

    await withEnv(TEST_SECRETS, async () => {
      // Unauthenticated runIngestAction throws before calling ingest
      await assert.rejects(() => actions.runIngestAction("rss"), /Unauthorized/i);
      assert.equal(state.ingestCalls.rss, 0);

      // Invalid login fails without setting cookie
      const badForm = new FormData();
      badForm.set("secret", "wrong");
      const badLogin = await actions.loginAdminAction({ error: null }, badForm);
      assert.ok(badLogin.error);
      assert.equal(state.cookieStore.has(ADMIN_SESSION_COOKIE_NAME), false);

      // Valid login sets HttpOnly SameSite=Lax cookie
      const goodForm = new FormData();
      goodForm.set("secret", "login-secret-unit-test");
      const goodLogin = await actions.loginAdminAction({ error: null }, goodForm);
      assert.equal(goodLogin.error, null);
      const cookieEntry = state.cookieStore.get(ADMIN_SESSION_COOKIE_NAME);
      assert.ok(cookieEntry);
      assert.equal(cookieEntry.options?.httpOnly, true);
      assert.equal(cookieEntry.options?.sameSite, "lax");

      // Cross-origin runIngestAction is rejected even with valid session cookie
      state.requestHeaders.set("origin", "https://attacker.example.com");
      await assert.rejects(() => actions.runIngestAction("rss"), /Unauthorized/i);
      assert.equal(state.ingestCalls.rss, 0);

      // Same-origin runIngestAction succeeds
      state.requestHeaders.set("origin", "http://localhost:3000");
      await actions.runIngestAction("rss");
      assert.equal(state.ingestCalls.rss, 1);

      // Logout clears cookie and blocks subsequent ingest
      await actions.logoutAdminAction();
      assert.equal(state.cookieStore.has(ADMIN_SESSION_COOKIE_NAME), false);
      await assert.rejects(() => actions.runIngestAction("rss"), /Unauthorized/i);
      assert.equal(state.ingestCalls.rss, 1);
    });
  });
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
