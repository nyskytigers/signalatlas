import { Client } from "pg";
import { loadLocalTestEnv } from "./local-db-safety";

async function main() {
  const envArgIndex = process.argv.indexOf("--env-file");
  const envFile =
    envArgIndex >= 0 && process.argv[envArgIndex + 1]
      ? process.argv[envArgIndex + 1]
      : ".env.test";

  const loaded = loadLocalTestEnv(envFile);
  const client = new Client({
    connectionString: loaded.databaseUrl,
  });

  await client.connect();
  try {
    const infoResult = await client.query<{
      current_database: string;
      server_addr: string | null;
      server_port: number;
      version: string;
    }>(
      "SELECT current_database(), inet_server_addr()::text AS server_addr, inet_server_port() AS server_port, version()"
    );

    const availableVectorResult = await client.query<{
      name: string;
      default_version: string;
      installed_version: string | null;
    }>(
      "SELECT name, default_version, installed_version FROM pg_available_extensions WHERE name = 'vector'"
    );

    const installedVectorResult = await client.query<{
      extname: string;
      extversion: string;
    }>(
      "SELECT extname, extversion FROM pg_extension WHERE extname = 'vector'"
    );

    const info = infoResult.rows[0];
    const availableVector = availableVectorResult.rows[0] ?? null;
    const installedVector = installedVectorResult.rows[0] ?? null;

    if (!availableVector) {
      throw new Error(
        "pgvector extension ('vector') is not available in pg_available_extensions."
      );
    }

    console.log(
      JSON.stringify(
        {
          ok: true,
          target: {
            host: loaded.target.host,
            port: loaded.target.port,
            database: loaded.target.database,
          },
          server: info,
          pgvectorAvailable: availableVector,
          pgvectorInstalled: installedVector,
        },
        null,
        2
      )
    );
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[verify-local-db] ${message}`);
  process.exit(1);
});
