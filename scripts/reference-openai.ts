import "dotenv/config";
import { prisma } from "../db/prisma";
import {
  assessSignalWithOpenAIReference,
  comparisonSummaryFor,
  createOpenAIReferenceEvaluatorProvider,
  getOpenAIReferenceEvaluatorConfig,
  getSignalRelevanceComparison,
  OpenAIReferenceDisabledError,
  OpenAIReferenceEvaluatorError,
  selectOpenAIReferenceCandidates,
  validateProviderAssessment,
  type ProviderRelevanceAssessment,
} from "../lib/ai/relevance";

type CliArgs = {
  signalId: string | null;
  execute: boolean;
  dryRun: boolean;
  storeRawResponse: boolean;
  limit: number | null;
  confidenceBelow: number | null;
  syntheticLiveCheck: boolean;
};

function parseArgs(argv: readonly string[]): CliArgs {
  let signalId: string | null = null;
  let execute = false;
  let dryRun = false;
  let storeRawResponse = false;
  let limit: number | null = null;
  let confidenceBelow: number | null = null;
  let syntheticLiveCheck = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--signal-id") {
      signalId = argv[index + 1] ?? null;
      index += 1;
      continue;
    }
    if (arg === "--limit") {
      limit = Number(argv[index + 1]);
      index += 1;
      continue;
    }
    if (arg === "--confidence-below") {
      confidenceBelow = Number(argv[index + 1]);
      index += 1;
      continue;
    }
    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (arg === "--execute") {
      execute = true;
      continue;
    }
    if (arg === "--store-raw-response") {
      storeRawResponse = true;
      continue;
    }
    if (arg === "--synthetic-live-check") {
      syntheticLiveCheck = true;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      printUsage();
      process.exit(0);
    }
    throw new Error(`Unknown argument: ${arg}`);
  }

  if (dryRun && execute) throw new Error("--dry-run and --execute cannot be used together.");
  if (storeRawResponse && !execute) {
    throw new Error("--store-raw-response requires --execute.");
  }

  return { signalId, execute, dryRun, storeRawResponse, limit, confidenceBelow, syntheticLiveCheck };
}

function printUsage() {
  console.log(
    [
      "Usage:",
      "  npm run reference:openai -- --signal-id <id> --dry-run",
      "  npm run reference:openai -- --signal-id <id> --execute [--store-raw-response]",
      "  npm run reference:openai -- --confidence-below <0..1> [--limit <1..10>] [--dry-run]",
      "  npm run reference:openai -- --confidence-below <0..1> [--limit <1..10>] --execute [--store-raw-response]",
      "  npm run reference:openai -- --synthetic-live-check --execute",
    ].join("\n")
  );
}

function errorCode(error: unknown) {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }
  return "unknown_error";
}

function safeErrorForCli(error: unknown) {
  if (error instanceof OpenAIReferenceEvaluatorError && error.httpMetadata) {
    return {
      code: error.code,
      httpStatus: error.httpMetadata.status,
      error: {
        type: error.httpMetadata.error.type,
        code: error.httpMetadata.error.code,
        param: error.httpMetadata.error.param,
        message: error.httpMetadata.error.message,
      },
      "x-request-id": error.httpMetadata.requestId,
    };
  }

  return {
    code: errorCode(error),
    message: error instanceof Error ? error.message : String(error),
  };
}

async function printSignalDryRun(signalId: string) {
  const signal = await prisma.signal.findUnique({
    where: { id: signalId },
    select: { id: true, title: true },
  });

  if (!signal) throw new Error(`Signal not found: ${signalId}`);
  console.log(
    JSON.stringify(
      {
        dryRun: true,
        mode: "single",
        provider: "openai",
        signalId: signal.id,
        title: signal.title,
      },
      null,
      2
    )
  );
}

async function runSingle(signalId: string, storeRawResponse: boolean) {
  const result = await assessSignalWithOpenAIReference(signalId, { storeRawResponse });
  const comparison = await getSignalRelevanceComparison(signalId);
  console.log(JSON.stringify(comparisonSummaryFor(result, comparison), null, 2));
}

async function runCandidateBatch(args: CliArgs) {
  const config = getOpenAIReferenceEvaluatorConfig();
  const candidates = await selectOpenAIReferenceCandidates({
    limit: args.limit ?? config.maxBatchSize,
    confidenceThreshold: args.confidenceBelow ?? config.confidenceThreshold,
  });

  if (args.dryRun || !args.execute) {
    console.log(
      JSON.stringify(
        {
          dryRun: args.dryRun,
          executionRequired: !args.dryRun,
          mode: "candidate_batch",
          provider: "openai",
          count: candidates.length,
          candidates,
        },
        null,
        2
      )
    );
    if (!args.dryRun) process.exitCode = 1;
    return;
  }

  const results = [];
  let failed = false;
  for (const candidate of candidates) {
    try {
      const result = await assessSignalWithOpenAIReference(candidate.signalId, {
        storeRawResponse: args.storeRawResponse,
      });
      const comparison = await getSignalRelevanceComparison(candidate.signalId);
      results.push(comparisonSummaryFor(result, comparison));
    } catch (error) {
      failed = true;
      results.push({
        status: "failed",
        signalId: candidate.signalId,
        provider: "openai",
        ...safeErrorForCli(error),
      });
    }
  }

  console.log(
    JSON.stringify({ status: failed ? "partial" : "completed", count: results.length, results }, null, 2)
  );
  if (failed) process.exitCode = 1;
}

async function runSyntheticLiveCheck() {
  const provider = createOpenAIReferenceEvaluatorProvider();
  const startedAt = performance.now();
  const result = await provider.assess(
    {
      title: "Fictional reef mapping robot dataset",
      summary:
        "A fictional lab releases a small underwater imagery dataset and code for coral reef 3D reconstruction.",
      signalType: "DATASET",
      sourceName: "Synthetic Marine Lab",
      canonicalUrl: "https://example.invalid/synthetic-signal",
      domains: ["oceanMapping"],
      technologies: ["photogrammetry"],
      organizations: ["Synthetic Marine Lab"],
      keywords: ["underwater mapping", "3d reconstruction"],
    },
    { storeRawResponse: false, maxRetries: 0 }
  );
  const validation = validateProviderAssessment(result.assessment as ProviderRelevanceAssessment, {
    expectedProvider: "openai",
  });

  console.log(
    JSON.stringify(
      {
        model: provider.model,
        status: "success",
        resultStatus: "completed",
        latencyMs: Math.round(performance.now() - startedAt),
        inputTokens: result.requestMetadata.tokenUsage?.promptTokens ?? null,
        outputTokens: result.requestMetadata.tokenUsage?.completionTokens ?? null,
        schemaValidationPassed: validation.ok,
      },
      null,
      2
    )
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.syntheticLiveCheck) {
    if (!args.execute) {
      console.error(JSON.stringify({ status: "not_executed", code: "execution_required" }, null, 2));
      process.exitCode = 1;
      return;
    }
    await runSyntheticLiveCheck();
    return;
  }

  if (args.signalId) {
    if (args.dryRun) {
      await printSignalDryRun(args.signalId);
      return;
    }
    if (!args.execute) {
      console.error(JSON.stringify({ status: "not_executed", code: "execution_required" }, null, 2));
      process.exitCode = 1;
      return;
    }
    await runSingle(args.signalId, args.storeRawResponse);
    return;
  }

  if (args.confidenceBelow != null || args.limit != null) {
    await runCandidateBatch(args);
    return;
  }

  printUsage();
  process.exitCode = 1;
}

main()
  .catch((error) => {
    const disabled = error instanceof OpenAIReferenceDisabledError;
    console.error(
      JSON.stringify(
        {
          status: "failed",
          ...(disabled
            ? { code: "provider_disabled", message: error.message }
            : safeErrorForCli(error)),
        },
        null,
        2
      )
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
