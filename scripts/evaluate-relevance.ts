import path from "node:path";
import {
  evaluateDeterministicGoldenSet,
  formatEvaluationReport,
  formatEvaluationReportMarkdown,
  loadGoldenSet,
} from "../lib/ai/relevance";

type CliArgs = {
  fixture: string;
  format: "text" | "json" | "markdown";
  failOnThresholds: boolean;
};

function printUsage() {
  console.log(
    [
      "Usage:",
      "  npm run evaluate:relevance",
      "  npm run evaluate:relevance -- --fixture tests/fixtures/relevance-golden-set.json",
      "  npm run evaluate:relevance -- --json",
      "  npm run evaluate:relevance -- --markdown",
      "  npm run evaluate:relevance -- --fail-on-thresholds",
      "",
      "This command is offline-only. It does not call NVIDIA, OpenAI, or the database.",
    ].join("\n")
  );
}

function parseArgs(argv: readonly string[]): CliArgs {
  let fixture = "tests/fixtures/relevance-golden-set.json";
  let format: CliArgs["format"] = "text";
  let failOnThresholds = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--fixture") {
      fixture = argv[index + 1] ?? "";
      index += 1;
      continue;
    }
    if (arg === "--json") {
      format = "json";
      continue;
    }
    if (arg === "--markdown") {
      format = "markdown";
      continue;
    }
    if (arg === "--fail-on-thresholds") {
      failOnThresholds = true;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      printUsage();
      process.exit(0);
    }
    throw new Error(`Unknown argument: ${arg}`);
  }

  if (!fixture) throw new Error("--fixture requires a path.");
  return { fixture, format, failOnThresholds };
}

function printReport(report: ReturnType<typeof evaluateDeterministicGoldenSet>, format: CliArgs["format"]) {
  if (format === "json") {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  if (format === "markdown") {
    console.log(formatEvaluationReportMarkdown(report));
    return;
  }
  console.log(formatEvaluationReport(report));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const fixturePath = path.resolve(process.cwd(), args.fixture);
  const items = loadGoldenSet(fixturePath);
  const report = evaluateDeterministicGoldenSet(items);

  printReport(report, args.format);

  if (args.failOnThresholds && !report.passedThresholds) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
