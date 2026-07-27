# OpenAI Reference Evaluator

Milestone 4.5 adds an optional OpenAI reference evaluator for manual comparison against deterministic and NVIDIA relevance assessments. It does not replace deterministic scoring, overwrite NVIDIA assessments, run during ingestion, run during retrieval, run during page rendering, or expose a public GPT endpoint.

## Architecture

- `lib/ai/relevance/providers/openai.ts` implements the OpenAI provider.
- `lib/ai/relevance/service.ts` persists OpenAI assessments through the same append-only path used by NVIDIA.
- `lib/ai/relevance/comparison.ts` provides deterministic, NVIDIA, OpenAI, and placeholder human comparison primitives.
- `scripts/reference-openai.ts` is the manual execution entry point.

The existing `SignalRelevanceAssessment` schema can represent OpenAI assessments with `provider = "openai"`, so this milestone does not need a Prisma migration.

## OpenAI API Selection

The evaluator uses the OpenAI Responses API at `/v1/responses`. The official OpenAI text-generation guide recommends the Responses API for new text-generation applications, especially reasoning models. Structured Outputs are requested with `text.format.type = "json_schema"` and `strict = true`.

Default model:

```env
OPENAI_REFERENCE_EVALUATOR_MODEL=gpt-5.6-luna
```

`gpt-5.6-luna` is the configured default because the official [model catalog](https://developers.openai.com/api/docs/models) describes it as the GPT-5.6 model optimized for cost-sensitive workloads. The catalog documents Responses API availability, a 1,050,000-token context window, 128,000 max output tokens, and text token pricing of $1.00 per 1M input tokens and $6.00 per 1M output tokens. Pricing was checked on 2026-07-18 and may change; actual request cost depends on actual token usage and current account pricing.

The local `OPENAI_API_KEY` check returned HTTP 401 during implementation, so account-specific model availability, token-usage mapping, and the synthetic live check remain unverified with the configured key. The request shape follows the documented [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) and [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) contracts and is covered by mocked tests.

## Configuration

```env
OPENAI_REFERENCE_EVALUATOR_ENABLED=false
OPENAI_API_KEY=
OPENAI_REFERENCE_EVALUATOR_MODEL=gpt-5.6-luna
OPENAI_REFERENCE_EVALUATOR_BASE_URL=https://api.openai.com/v1
OPENAI_REFERENCE_EVALUATOR_TIMEOUT_MS=15000
OPENAI_REFERENCE_EVALUATOR_MAX_BATCH_SIZE=10
OPENAI_REFERENCE_EVALUATOR_CONFIDENCE_THRESHOLD=0.65
OPENAI_REFERENCE_EVALUATOR_MAX_RETRIES=1
```

The evaluator is disabled by default. Batch size is capped at 10, retry count is capped at 5, and timeout values must stay between 100 ms and 120,000 ms.

## Manual Use

Single Signal dry run:

```bash
npm run reference:openai -- --signal-id <id> --dry-run
```

Single Signal live assessment:

```bash
npm run reference:openai -- --signal-id <id> --execute
```

Bounded low-NVIDIA-confidence candidate dry run:

```bash
npm run reference:openai -- --confidence-below 0.65 --limit 5 --dry-run
```

Bounded candidate execution:

```bash
npm run reference:openai -- --confidence-below 0.65 --limit 5 --execute
```

Synthetic live check:

```bash
npm run reference:openai -- --synthetic-live-check --execute
```

The synthetic check uses fictional data only and prints only model ID, success/failure status, latency, token counts, and schema-validation status. Every paid request requires `--execute`; candidate listing and dry runs make no OpenAI request.

## Safety

The OpenAI provider uses the same normalized Signal input path as NVIDIA and does not include raw Signal payloads in CLI output. It stores raw provider responses only when explicitly requested with `--store-raw-response`.

Application code remains authoritative for taxonomy validation, score range validation, final weighted score calculation, score-band assignment, persistence, and comparison. GPT output is a reference assessment, not the canonical Signal relevance score.
