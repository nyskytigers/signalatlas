import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

const ALLOWED_LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const ALLOWED_SSL_MODES = new Set(["", "disable"]);
const DISALLOWED_PLACEHOLDER_PASSWORDS = new Set([
  "",
  "REPLACE_WITH_LOCAL_TEST_PASSWORD",
  "password",
]);

export interface SafeLocalTestDbTarget {
  host: string;
  port: number;
  database: string;
  sslmode: string | null;
  redactedUrl: string;
}

export interface SafetyCheckOptions {
  disallowedPorts?: ReadonlySet<number>;
}

const DEFAULT_DISALLOWED_PORTS = new Set([5432]);

export function redactDatabaseUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username) {
      parsed.username = "***";
    }
    if (parsed.password) {
      parsed.password = "***";
    }
    return parsed.toString();
  } catch {
    return "<invalid-database-url>";
  }
}

export function assertSafeLocalTestDatabaseUrl(
  rawUrl: string | undefined | null,
  options: SafetyCheckOptions = {}
): SafeLocalTestDbTarget {
  if (!rawUrl || !rawUrl.trim()) {
    throw new Error(
      "Fail-closed DB safety check: DATABASE_URL is missing or empty."
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(
      "Fail-closed DB safety check: DATABASE_URL is not a valid URL."
    );
  }

  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new Error(
      `Fail-closed DB safety check: unsupported protocol "${parsed.protocol}".`
    );
  }

  const normalizedHost = parsed.hostname.toLowerCase();
  if (!ALLOWED_LOCAL_HOSTS.has(normalizedHost)) {
    throw new Error(
      `Fail-closed DB safety check: host "${normalizedHost}" is not an allowed local loopback host (127.0.0.1, localhost, ::1). Refusing potential remote/Neon connection.`
    );
  }

  if (!parsed.port) {
    throw new Error(
      "Fail-closed DB safety check: an explicit non-default port is required for the isolated test database."
    );
  }

  const port = Number(parsed.port);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(
      `Fail-closed DB safety check: invalid port "${parsed.port}".`
    );
  }

  const disallowedPorts = options.disallowedPorts ?? DEFAULT_DISALLOWED_PORTS;
  if (disallowedPorts.has(port)) {
    throw new Error(
      `Fail-closed DB safety check: port ${port} is disallowed for isolated test commands to avoid colliding with existing local databases.`
    );
  }

  const database = parsed.pathname.replace(/^\/+/, "");
  if (!database || (!database.endsWith("_test") && !database.endsWith("-test"))) {
    throw new Error(
      `Fail-closed DB safety check: database "${database || "<empty>"}" must end with "_test" or "-test".`
    );
  }

  const sslmode = parsed.searchParams.get("sslmode")?.toLowerCase() ?? null;
  if (sslmode !== null && !ALLOWED_SSL_MODES.has(sslmode)) {
    throw new Error(
      `Fail-closed DB safety check: sslmode="${sslmode}" is rejected for local test databases (only omitted or "disable" is allowed).`
    );
  }

  if (!parsed.username) {
    throw new Error(
      "Fail-closed DB safety check: database username must be set."
    );
  }

  const decodedPassword = decodeURIComponent(parsed.password);
  if (DISALLOWED_PLACEHOLDER_PASSWORDS.has(decodedPassword)) {
    throw new Error(
      "Fail-closed DB safety check: a non-placeholder local test password must be configured."
    );
  }

  return {
    host: normalizedHost,
    port,
    database,
    sslmode,
    redactedUrl: redactDatabaseUrl(parsed.toString()),
  };
}

export interface LoadedTestDbEnv {
  envFilePath: string;
  databaseUrl: string;
  target: SafeLocalTestDbTarget;
  parsedVars: Record<string, string>;
}

export function loadLocalTestEnv(
  envFileRelativePath = ".env.test",
  cwd = process.cwd()
): LoadedTestDbEnv {
  if (process.env.DATABASE_URL) {
    // Reject if caller shell already exports an unsafe/remote DATABASE_URL.
    assertSafeLocalTestDatabaseUrl(process.env.DATABASE_URL);
  }

  const envFilePath = path.resolve(cwd, envFileRelativePath);
  if (!fs.existsSync(envFilePath)) {
    throw new Error(
      `Fail-closed DB safety check: test env file "${envFileRelativePath}" not found. Copy .env.test.example to .env.test first.`
    );
  }

  const rawContents = fs.readFileSync(envFilePath, "utf8");
  const parsedVars = dotenv.parse(rawContents);
  const databaseUrl = parsedVars.DATABASE_URL;
  const target = assertSafeLocalTestDatabaseUrl(databaseUrl);

  return {
    envFilePath,
    databaseUrl,
    target,
    parsedVars,
  };
}

if (require.main === module) {
  try {
    const envArgIndex = process.argv.indexOf("--env-file");
    const envFile =
      envArgIndex >= 0 && process.argv[envArgIndex + 1]
        ? process.argv[envArgIndex + 1]
        : ".env.test";
    const loaded = loadLocalTestEnv(envFile);
    console.log(
      JSON.stringify(
        {
          ok: true,
          envFile,
          host: loaded.target.host,
          port: loaded.target.port,
          database: loaded.target.database,
          sslmode: loaded.target.sslmode,
          redactedUrl: loaded.target.redactedUrl,
        },
        null,
        2
      )
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exit(1);
  }
}
