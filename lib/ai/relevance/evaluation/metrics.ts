import { calculateDeterministicRelevance, scoreToBand } from "../../../relevance";
import { resolveTechnologyNames } from "../../../signals";
import type {
  AgreementMetric,
  DeterministicGoldenSetEvaluationOptions,
  EvaluatedRelevanceRecord,
  EvaluationThresholds,
  ProviderPricing,
  RelevanceEvaluationReport,
  RelevanceGoldenFixtureItem,
  TechnologyTagMetrics,
  ThresholdResult,
} from "./types";
import { fixtureToSignalInput } from "./golden-set";

export const DEFAULT_EVALUATION_THRESHOLDS: EvaluationThresholds = {
  highRelevanceRecall: 0.7,
  irrelevantItemPrecision: 0.7,
  domainClassificationAccuracy: 0.65,
  technologyTagF1: 0.6,
  scoreMeanAbsoluteError: 25,
};

function stableStrings(values: readonly string[] | null | undefined) {
  return Array.from(
    new Set(
      (values ?? [])
        .map((value) => value.normalize("NFKC").replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .map((value) => value.toLowerCase().replace(/[^a-z0-9]+/g, ""))
    )
  ).sort((a, b) => a.localeCompare(b));
}

function stableTechnologies(values: readonly string[] | null | undefined) {
  return stableStrings(resolveTechnologyNames(values ?? []));
}

function expectedIrrelevant(item: RelevanceGoldenFixtureItem) {
  return item.expectedBand === "IGNORE" || item.humanScore < 25;
}

function predictedIrrelevant(record: EvaluatedRelevanceRecord) {
  return record.band === "IGNORE" || record.finalScore < 25;
}

function expectedHigh(item: RelevanceGoldenFixtureItem) {
  return item.expectedBand === "HIGH" || item.humanScore >= 75;
}

function predictedHigh(record: EvaluatedRelevanceRecord) {
  return record.band === "HIGH" || record.finalScore >= 75;
}

function roundMetric(value: number) {
  return Math.round(value * 10000) / 10000;
}

function mean(values: readonly number[]) {
  if (values.length === 0) return null;
  return roundMetric(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function findRecord(records: readonly EvaluatedRelevanceRecord[], fixtureId: string) {
  return records.find((record) => record.fixtureId === fixtureId) ?? null;
}

function sameSet(left: readonly string[], right: readonly string[]) {
  if (left.length !== right.length) return false;
  return left.every((value, index) => value === right[index]);
}

export function calculateHighRelevanceRecall(
  items: readonly RelevanceGoldenFixtureItem[],
  records: readonly EvaluatedRelevanceRecord[]
) {
  const highItems = items.filter(expectedHigh);
  if (highItems.length === 0) return null;
  const hits = highItems.filter((item) => {
    const record = findRecord(records, item.id);
    return record ? predictedHigh(record) : false;
  }).length;
  return roundMetric(hits / highItems.length);
}

export function calculateIrrelevantItemPrecision(
  items: readonly RelevanceGoldenFixtureItem[],
  records: readonly EvaluatedRelevanceRecord[]
) {
  const itemById = new Map(items.map((item) => [item.id, item]));
  const irrelevantPredictions = records.filter(predictedIrrelevant);
  if (irrelevantPredictions.length === 0) return null;
  const trueIrrelevant = irrelevantPredictions.filter((record) => {
    const item = itemById.get(record.fixtureId);
    return item ? expectedIrrelevant(item) : false;
  }).length;
  return roundMetric(trueIrrelevant / irrelevantPredictions.length);
}

export function calculateDomainClassificationAccuracy(
  items: readonly RelevanceGoldenFixtureItem[],
  records: readonly EvaluatedRelevanceRecord[]
) {
  if (items.length === 0) return null;
  const correct = items.filter((item) => {
    const record = findRecord(records, item.id);
    return record ? sameSet(stableStrings(item.expectedDomains), stableStrings(record.domains)) : false;
  }).length;
  return roundMetric(correct / items.length);
}

export function calculateTechnologyTagMetrics(
  items: readonly RelevanceGoldenFixtureItem[],
  records: readonly EvaluatedRelevanceRecord[]
): TechnologyTagMetrics {
  let truePositives = 0;
  let falsePositives = 0;
  let falseNegatives = 0;

  for (const item of items) {
    const record = findRecord(records, item.id);
    const expected = new Set(stableTechnologies(item.expectedTechnologies));
    const predicted = new Set(stableTechnologies(record?.technologies ?? []));

    for (const value of predicted) {
      if (expected.has(value)) truePositives += 1;
      else falsePositives += 1;
    }
    for (const value of expected) {
      if (!predicted.has(value)) falseNegatives += 1;
    }
  }

  const precisionDenominator = truePositives + falsePositives;
  const recallDenominator = truePositives + falseNegatives;
  const precision =
    precisionDenominator === 0 ? null : roundMetric(truePositives / precisionDenominator);
  const recall = recallDenominator === 0 ? null : roundMetric(truePositives / recallDenominator);
  const f1 =
    precision === null || recall === null || precision + recall === 0
      ? null
      : roundMetric((2 * precision * recall) / (precision + recall));

  return { truePositives, falsePositives, falseNegatives, precision, recall, f1 };
}

export function calculateScoreMeanAbsoluteError(
  items: readonly RelevanceGoldenFixtureItem[],
  records: readonly EvaluatedRelevanceRecord[]
) {
  return mean(
    items
      .map((item) => {
        const record = findRecord(records, item.id);
        return record ? Math.abs(record.finalScore - item.humanScore) : null;
      })
      .filter((value): value is number => value !== null)
  );
}

export function calculateProviderAgreement(
  leftProvider: string,
  rightProvider: string,
  records: readonly EvaluatedRelevanceRecord[],
  options: { scoreTolerance?: number } = {}
): AgreementMetric {
  const tolerance = options.scoreTolerance ?? 10;
  const leftRecords = records.filter((record) => record.provider === leftProvider);
  const rightByFixture = new Map(
    records
      .filter((record) => record.provider === rightProvider)
      .map((record) => [record.fixtureId, record])
  );
  const pairs = leftRecords
    .map((left) => ({ left, right: rightByFixture.get(left.fixtureId) ?? null }))
    .filter((pair): pair is { left: EvaluatedRelevanceRecord; right: EvaluatedRelevanceRecord } =>
      pair.right !== null
    );

  if (pairs.length === 0) {
    return {
      compared: 0,
      scoreMeanAbsoluteDelta: null,
      scoreWithinToleranceRate: null,
      bandAgreementRate: null,
    };
  }

  const deltas = pairs.map((pair) => Math.abs(pair.left.finalScore - pair.right.finalScore));
  const withinTolerance = deltas.filter((delta) => delta <= tolerance).length;
  const bandMatches = pairs.filter((pair) => pair.left.band === pair.right.band).length;
  return {
    compared: pairs.length,
    scoreMeanAbsoluteDelta: mean(deltas),
    scoreWithinToleranceRate: roundMetric(withinTolerance / pairs.length),
    bandAgreementRate: roundMetric(bandMatches / pairs.length),
  };
}

function costForRecord(record: EvaluatedRelevanceRecord, pricing: ProviderPricing | undefined) {
  const usage = record.requestMetadata?.tokenUsage;
  if (!usage || !pricing) return 0;

  const promptTokens = usage.promptTokens ?? 0;
  const completionTokens = usage.completionTokens ?? 0;
  const totalTokens = usage.totalTokens ?? promptTokens + completionTokens;
  if (pricing.totalPerMillionTokens !== undefined) {
    return (totalTokens / 1_000_000) * pricing.totalPerMillionTokens;
  }
  return (
    (promptTokens / 1_000_000) * (pricing.inputPerMillionTokens ?? 0) +
    (completionTokens / 1_000_000) * (pricing.outputPerMillionTokens ?? 0)
  );
}

export function calculateAverageCostPer1000Signals(
  records: readonly EvaluatedRelevanceRecord[],
  pricing: Record<string, ProviderPricing> = {}
) {
  if (records.length === 0) return null;
  const totalCost = records.reduce(
    (sum, record) => sum + costForRecord(record, pricing[record.provider]),
    0
  );
  return roundMetric((totalCost / records.length) * 1000);
}

export function calculateAverageProcessingTime(records: readonly EvaluatedRelevanceRecord[]) {
  return mean(
    records
      .map((record) => record.requestMetadata?.durationMs)
      .filter((value): value is number => typeof value === "number" && Number.isFinite(value))
  );
}

export function evaluateThresholds(
  report: Pick<
    RelevanceEvaluationReport,
    | "highRelevanceRecall"
    | "irrelevantItemPrecision"
    | "domainClassificationAccuracy"
    | "technologyTagMetrics"
    | "scoreMeanAbsoluteError"
  >,
  thresholds: EvaluationThresholds
): ThresholdResult[] {
  const values = {
    highRelevanceRecall: report.highRelevanceRecall,
    irrelevantItemPrecision: report.irrelevantItemPrecision,
    domainClassificationAccuracy: report.domainClassificationAccuracy,
    technologyTagF1: report.technologyTagMetrics.f1,
    scoreMeanAbsoluteError: report.scoreMeanAbsoluteError,
  };

  return (Object.keys(thresholds) as Array<keyof EvaluationThresholds>).map((metric) => {
    const direction = metric === "scoreMeanAbsoluteError" ? "lte" : "gte";
    const actual = values[metric];
    const threshold = thresholds[metric];
    const passed =
      actual !== null && (direction === "gte" ? actual >= threshold : actual <= threshold);
    return { metric, actual, threshold, passed, direction };
  });
}

export function deterministicRecordForFixture(
  item: RelevanceGoldenFixtureItem
): EvaluatedRelevanceRecord {
  const input = fixtureToSignalInput(item);
  const assessment = calculateDeterministicRelevance(input);
  return {
    fixtureId: item.id,
    provider: "deterministic",
    finalScore: assessment.finalScore,
    band: scoreToBand(assessment.finalScore),
    domains: stableStrings(item.expectedDomains),
    technologies: stableTechnologies(item.technologies),
    humanScore: item.humanScore,
    humanConfidence: item.humanConfidence,
    requestMetadata: { durationMs: 0 },
  };
}

export function humanRecordForFixture(item: RelevanceGoldenFixtureItem): EvaluatedRelevanceRecord {
  return {
    fixtureId: item.id,
    provider: "human",
    finalScore: item.humanScore,
    band: item.expectedBand,
    domains: stableStrings(item.expectedDomains),
    technologies: stableTechnologies(item.expectedTechnologies),
    humanScore: item.humanScore,
    humanConfidence: item.humanConfidence,
  };
}

export function evaluateDeterministicGoldenSet(
  items: readonly RelevanceGoldenFixtureItem[],
  options: DeterministicGoldenSetEvaluationOptions = {}
): RelevanceEvaluationReport {
  const thresholds = { ...DEFAULT_EVALUATION_THRESHOLDS, ...options.thresholds };
  const deterministicRecords = items.map(deterministicRecordForFixture);
  const humanRecords = items.map(humanRecordForFixture);
  const records = [
    ...deterministicRecords,
    ...humanRecords,
    ...(options.providerRecords ?? []),
  ].sort((a, b) => a.fixtureId.localeCompare(b.fixtureId) || a.provider.localeCompare(b.provider));
  const highRelevanceRecall = calculateHighRelevanceRecall(items, deterministicRecords);
  const irrelevantItemPrecision = calculateIrrelevantItemPrecision(items, deterministicRecords);
  const domainClassificationAccuracy = calculateDomainClassificationAccuracy(
    items,
    deterministicRecords
  );
  const technologyTagMetrics = calculateTechnologyTagMetrics(items, deterministicRecords);
  const scoreMeanAbsoluteError = calculateScoreMeanAbsoluteError(items, deterministicRecords);
  const partialReport = {
    highRelevanceRecall,
    irrelevantItemPrecision,
    domainClassificationAccuracy,
    technologyTagMetrics,
    scoreMeanAbsoluteError,
  };
  const thresholdResults = evaluateThresholds(partialReport, thresholds);

  return {
    fixtureCount: items.length,
    evaluatedCount: deterministicRecords.length,
    ...partialReport,
    nvidiaOpenAiAgreement: calculateProviderAgreement("nvidia", "openai", records),
    nvidiaHumanAgreement: calculateProviderAgreement("nvidia", "human", records),
    averageCostPer1000Signals: calculateAverageCostPer1000Signals(records, options.pricing),
    averageProcessingTimeMs: calculateAverageProcessingTime(records),
    thresholds: thresholdResults,
    passedThresholds: thresholdResults.every((result) => result.passed),
    records,
  };
}
