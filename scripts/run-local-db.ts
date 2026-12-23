import { spawnSync } from "node:child_process";
import { loadLocalTestEnv } from "./local-db-safety";

function quoteWindowsArg(arg: string): string {
  if (/^[A-Za-z0-9_./:=+-]+$/.test(arg)) {
    return arg;
  }
  return `"${arg.replace(/"/g, '\\"')}"`;
}

function parseArgs(argv: readonly string[]): {
  envFile: string;
  commandArgs: string[];
} {
  let envFile = ".env.test";
  let index = 0;

  while (index < argv.length) {
    const arg = argv[index];
    if (arg === "--") {
      return {
        envFile,
        commandArgs: argv.slice(index + 1),
      };
    }
    if (arg === "--env-file") {
      const value = argv[index + 1];
      if (!value) {
        throw new Error("--env-file requires a path argument.");
      }
      envFile = value;
      index += 2;
      continue;
    }
    return {
      envFile,
      commandArgs: argv.slice(index),
    };
  }

  return { envFile, commandArgs: [] };
}

function main() {
  const { envFile, commandArgs } = parseArgs(process.argv.slice(2));

  if (commandArgs.length === 0) {
    console.error(
      "Usage: ts-node --project tsconfig.scripts.json scripts/run-local-db.ts [--env-file .env.test] [--] <command> [args...]"
    );
    process.exit(1);
  }

  const loaded = loadLocalTestEnv(envFile);
  console.log(
    `[local-db-safety] Verified isolated target ${loaded.target.host}:${loaded.target.port}/${loaded.target.database} (${loaded.target.redactedUrl})`
  );

  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    ...loaded.parsedVars,
    DATABASE_URL: loaded.databaseUrl,
  };

  const [command, ...rest] = commandArgs;
  const result =
    process.platform === "win32"
      ? spawnSync(
          [command, ...rest.map(quoteWindowsArg)].join(" "),
          [],
          {
            env: childEnv,
            stdio: "inherit",
            shell: true,
          }
        )
      : spawnSync(command, rest, {
          env: childEnv,
          stdio: "inherit",
          shell: false,
        });

  if (result.error) {
    console.error(
      `[local-db-safety] Failed to run command: ${result.error.message}`
    );
    process.exit(1);
  }

  process.exit(result.status ?? 1);
}

try {
  main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[local-db-safety] ${message}`);
  process.exit(1);
}
