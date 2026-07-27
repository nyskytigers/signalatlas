# SignalAtlas Relevance Evaluation Suite

Milestone 4.6 adds an offline-first evaluation suite for tracking SignalAtlas relevance quality. The suite evaluates deterministic relevance against a curated golden set and can also calculate agreement, cost, and latency metrics for NVIDIA, OpenAI, and human assessment-like records when those records are supplied by tests or future tooling.

The default command does not call NVIDIA, OpenAI, Vercel, Prisma, or the database.

## Golden Set

The committed fixture is `tests/fixtures/relevance-golden-set.json`. Each item is fictional and includes:

- `id`
- `title`
- `summary`
- `signalType`
- `source`
- `url`
- `publishedAt`
- `keywords`
- `technologies`
- `organizations`
- `expectedDomains`
- `expectedTechnologies`
- `expectedBand`
- `expectedScore`
- `humanScore`
- `humanConfidence`
- `categories`
- `notes`

The fixture currently includes 24 examples across high, medium, low, and ignore bands, plus datasets, repositories, expeditions/discoveries, and opportunities. Dataset and repository fixture URLs are passed to the deterministic scorer as `datasetUrl` or `githubRepositoryUrl` so artifact-specific rules are exercised.

## Metrics

The suite reports:

- High-relevance recall: fraction of human-high items predicted as high.
- Irrelevant-item precision: fraction of predicted-ignore items that are truly irrelevant.
- Domain classification accuracy: exact normalized domain-set agreement. Current deterministic scoring does not infer new domain classes, so this tracks preservation of fixture taxonomy through the evaluation path.
- Technology precision, recall, and F1: micro-averaged over normalized technology sets.
- Score mean absolute error: average absolute difference between deterministic score and `humanScore`.
- NVIDIA/OpenAI agreement: score tolerance and band agreement when both provider records are supplied.
- NVIDIA/human agreement: score tolerance and band agreement when NVIDIA and human records are supplied.
- Average cost per 1,000 signals: calculated from supplied usage metadata and pricing tables.
- Average processing time: calculated from supplied duration metadata.

## Thresholds

Initial thresholds are conservative tracking gates:

- `highRelevanceRecall >= 0.70`
- `irrelevantItemPrecision >= 0.70`
- `domainClassificationAccuracy >= 0.65`
- `technologyTagF1 >= 0.60`
- `scoreMeanAbsoluteError <= 25`

Thresholds live in `lib/ai/relevance/evaluation/metrics.ts` as `DEFAULT_EVALUATION_THRESHOLDS` and can be adjusted as the golden set matures.

## How To Run

Readable console report:

```bash
npm run evaluate:relevance
```

Custom fixture:

```bash
npm run evaluate:relevance -- --fixture tests/fixtures/relevance-golden-set.json
```

JSON output:

```bash
npm run evaluate:relevance -- --json
```

Markdown output:

```bash
npm run evaluate:relevance -- --markdown
```

Fail the command when thresholds fail:

```bash
npm run evaluate:relevance -- --fail-on-thresholds
```

## Why Provider Calls Are Disabled

Evaluation should be reproducible, inexpensive, and safe to run in local development and CI. Live NVIDIA or OpenAI calls would introduce model drift, account-specific availability, latency variance, paid usage, and secret-handling risk. This milestone therefore only accepts provider-like records as data; it does not execute provider requests.

## Comparing Deterministic, NVIDIA, OpenAI, And Human Judgment

The deterministic path always runs against the golden set. Provider agreement metrics can compare NVIDIA/OpenAI/human-like records when supplied by future offline exports or tests. This lets SignalAtlas track where deterministic scoring, NVIDIA classification, OpenAI reference evaluation, and human labels converge or diverge without changing ingestion or scoring behavior.

## Limitations

- The fixture is small and fictional, so it is useful for regression tracking rather than statistical claims.
- Domain accuracy currently evaluates normalized taxonomy preservation, not domain inference, because deterministic relevance scoring does not generate domain labels.
- Cost metrics require caller-supplied pricing and usage metadata.
- Agreement metrics require caller-supplied provider records.

## Future Work

- Add larger reviewed golden sets with multiple human labels.
- Add offline imports for previously captured NVIDIA and OpenAI assessment records.
- Track metric trends in CI artifacts.
- Add per-category metrics for datasets, repositories, expeditions, opportunities, and irrelevant items.
- Add confusion matrices for band classification.
