import assert from "node:assert/strict";
import path from "node:path";
import {
  calculateAverageCostPer1000Signals,
  calculateAverageProcessingTime,
  calculateDomainClassificationAccuracy,
  calculateHighRelevanceRecall,
  calculateIrrelevantItemPrecision,
  calculateProviderAgreement,
  calculateScoreMeanAbsoluteError,
  calculateTechnologyTagMetrics,
  evaluateDeterministicGoldenSet,
  evaluateThresholds,
  formatEvaluationReport,
  loadGoldenSet,
  validateGoldenSet,
  type EvaluatedRelevanceRecord,
  type RelevanceGoldenFixtureItem,
} from "../lib/ai/relevance";

type TestFn = () => void | Promise<void>;
const tests: Array<{ name: string; fn: TestFn }> = [];

function test(name: string, fn: TestFn) {
  tests.push({ name, fn });
}

function item(overrides: Partial<RelevanceGoldenFixtureItem> = {}): RelevanceGoldenFixtureItem {
  return {
    id: "fixture-a",
    title: "Underwater archaeology photogrammetry dataset",
    summary: "A fictional dataset for submerged site reconstruction.",
    signalType: "DATASET",
    source: "Fixture Source",
    url: "https://example.org/dataset",
    publishedAt: "2026-01-01T00:00:00.000Z",
    keywords: ["dataset"],
    technologies: ["Photogrammetry"],
    organizations: ["Fixture Lab"],
    expectedDomains: ["marineArchaeology"],
    expectedTechnologies: ["Photogrammetry"],
    expectedBand: "HIGH",
    expectedScore: 80,
    humanScore: 80,
    humanConfidence: 0.9,
    categories: ["high", "dataset"],
    notes: "Fixture note.",
    ...overrides,
  };
}

function record(overrides: Partial<EvaluatedRelevanceRecord> = {}): EvaluatedRelevanceRecord {
  return {
    fixtureId: "fixture-a",
    provider: "deterministic",
    finalScore: 80,
    band: "HIGH",
    domains: ["marinearchaeology"],
    technologies: ["photogrammetry"],
    ...overrides,
  };
}

test("golden fixture validation accepts the committed fixture and rejects malformed input", () => {
  const fixturePath = path.resolve(process.cwd(), "tests/fixtures/relevance-golden-set.json");
  const items = loadGoldenSet(fixturePath);
  assert.equal(items.length, 24);
  assert.deepEqual(items.map((fixture) => fixture.id), [...items.map((fixture) => fixture.id)].sort());

  const invalid = validateGoldenSet([{ ...item(), id: "", humanScore: 120 }]);
  assert.equal(invalid.ok, false);
});

test("deterministic evaluation report generation is offline and deterministic", () => {
  const fixtures = [
    item(),
    item({
      id: "fixture-b",
      title: "Unrelated sports schedule",
      summary: "A fictional team schedule.",
      signalType: "NEWS",
      url: "https://example.org/sports",
      technologies: [],
      expectedDomains: [],
      expectedTechnologies: [],
      expectedBand: "IGNORE",
      expectedScore: 2,
      humanScore: 2,
      humanConfidence: 0.98,
      categories: ["ignore"],
    }),
  ];
  const first = evaluateDeterministicGoldenSet(fixtures);
  const second = evaluateDeterministicGoldenSet([...fixtures].reverse());

  assert.equal(first.fixtureCount, 2);
  assert.equal(first.evaluatedCount, 2);
  assert.equal(formatEvaluationReport(first).includes("SignalAtlas relevance evaluation"), true);
  assert.deepEqual(
    first.records.map((entry) => `${entry.fixtureId}:${entry.provider}`),
    second.records.map((entry) => `${entry.fixtureId}:${entry.provider}`)
  );
});

test("high-relevance recall calculation handles hits and misses", () => {
  const fixtures = [item({ id: "high-a" }), item({ id: "high-b", humanScore: 90 })];
  const records = [
    record({ fixtureId: "high-a", finalScore: 75, band: "HIGH" }),
    record({ fixtureId: "high-b", finalScore: 55, band: "MEDIUM" }),
  ];

  assert.equal(calculateHighRelevanceRecall(fixtures, records), 0.5);
});

test("irrelevant-item precision calculation uses predicted irrelevant items", () => {
  const fixtures = [
    item({ id: "ignore-a", expectedBand: "IGNORE", humanScore: 5 }),
    item({ id: "low-a", expectedBand: "LOW", humanScore: 35 }),
  ];
  const records = [
    record({ fixtureId: "ignore-a", finalScore: 5, band: "IGNORE" }),
    record({ fixtureId: "low-a", finalScore: 10, band: "IGNORE" }),
  ];

  assert.equal(calculateIrrelevantItemPrecision(fixtures, records), 0.5);
});

test("domain accuracy uses normalized exact set matches", () => {
  const fixtures = [
    item({ id: "domain-a", expectedDomains: ["marineArchaeology"] }),
    item({ id: "domain-b", expectedDomains: ["digitalHeritage"] }),
  ];
  const records = [
    record({ fixtureId: "domain-a", domains: ["marine archaeology"] }),
    record({ fixtureId: "domain-b", domains: ["oceanMapping"] }),
  ];

  assert.equal(calculateDomainClassificationAccuracy(fixtures, records), 0.5);
});

test("technology precision recall and F1 are micro-averaged", () => {
  const fixtures = [
    item({ id: "tech-a", expectedTechnologies: ["Photogrammetry", "AUV"] }),
    item({ id: "tech-b", expectedTechnologies: ["ROV"] }),
  ];
  const records = [
    record({ fixtureId: "tech-a", technologies: ["Photogrammetry", "SLAM"] }),
    record({ fixtureId: "tech-b", technologies: ["ROV"] }),
  ];
  const metrics = calculateTechnologyTagMetrics(fixtures, records);

  assert.equal(metrics.truePositives, 2);
  assert.equal(metrics.falsePositives, 1);
  assert.equal(metrics.falseNegatives, 1);
  assert.equal(metrics.precision, 0.6667);
  assert.equal(metrics.recall, 0.6667);
  assert.equal(metrics.f1, 0.6667);
});

test("score MAE calculation compares predictions to human scores", () => {
  const fixtures = [item({ id: "score-a", humanScore: 80 }), item({ id: "score-b", humanScore: 40 })];
  const records = [
    record({ fixtureId: "score-a", finalScore: 70 }),
    record({ fixtureId: "score-b", finalScore: 55 }),
  ];

  assert.equal(calculateScoreMeanAbsoluteError(fixtures, records), 12.5);
});

test("provider agreement compares NVIDIA, OpenAI, and human-like records", () => {
  const records = [
    record({ fixtureId: "a", provider: "nvidia", finalScore: 70, band: "MEDIUM" }),
    record({ fixtureId: "a", provider: "openai", finalScore: 77, band: "HIGH" }),
    record({ fixtureId: "a", provider: "human", finalScore: 75, band: "HIGH" }),
    record({ fixtureId: "b", provider: "nvidia", finalScore: 30, band: "LOW" }),
    record({ fixtureId: "b", provider: "openai", finalScore: 45, band: "LOW" }),
    record({ fixtureId: "b", provider: "human", finalScore: 28, band: "LOW" }),
  ];

  const nvidiaOpenAi = calculateProviderAgreement("nvidia", "openai", records);
  const nvidiaHuman = calculateProviderAgreement("nvidia", "human", records);
  assert.equal(nvidiaOpenAi.compared, 2);
  assert.equal(nvidiaOpenAi.scoreMeanAbsoluteDelta, 11);
  assert.equal(nvidiaOpenAi.scoreWithinToleranceRate, 0.5);
  assert.equal(nvidiaHuman.bandAgreementRate, 0.5);
});

test("cost per 1,000 and average processing time use request metadata", () => {
  const records = [
    record({
      provider: "openai",
      requestMetadata: {
        durationMs: 100,
        tokenUsage: { promptTokens: 1000, completionTokens: 500 },
      },
    }),
    record({
      fixtureId: "fixture-b",
      provider: "openai",
      requestMetadata: {
        durationMs: 300,
        tokenUsage: { promptTokens: 1000, completionTokens: 500 },
      },
    }),
  ];

  assert.equal(
    calculateAverageCostPer1000Signals(records, {
      openai: { inputPerMillionTokens: 1, outputPerMillionTokens: 6 },
    }),
    4
  );
  assert.equal(calculateAverageProcessingTime(records), 200);
});

test("empty input and division-by-zero cases return null metrics", () => {
  assert.equal(calculateHighRelevanceRecall([], []), null);
  assert.equal(calculateIrrelevantItemPrecision([], []), null);
  assert.equal(calculateDomainClassificationAccuracy([], []), null);
  assert.equal(calculateScoreMeanAbsoluteError([], []), null);
  assert.equal(calculateTechnologyTagMetrics([], []).precision, null);
  assert.equal(calculateProviderAgreement("nvidia", "openai", []).compared, 0);
  assert.equal(calculateAverageCostPer1000Signals([]), null);
  assert.equal(calculateAverageProcessingTime([]), null);
});

test("threshold pass and fail behavior is explicit", () => {
  const results = evaluateThresholds(
    {
      highRelevanceRecall: 0.8,
      irrelevantItemPrecision: 0.8,
      domainClassificationAccuracy: 0.8,
      technologyTagMetrics: {
        truePositives: 1,
        falsePositives: 0,
        falseNegatives: 0,
        precision: 1,
        recall: 1,
        f1: 0.8,
      },
      scoreMeanAbsoluteError: 30,
    },
    {
      highRelevanceRecall: 0.7,
      irrelevantItemPrecision: 0.7,
      domainClassificationAccuracy: 0.65,
      technologyTagF1: 0.6,
      scoreMeanAbsoluteError: 25,
    }
  );

  assert.deepEqual(
    results.map((result) => result.passed),
    [true, true, true, true, false]
  );
});

async function run() {
  for (const { name, fn } of tests) {
    await fn();
    console.log(`ok - ${name}`);
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
