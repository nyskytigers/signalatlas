import type { RelevanceBand, RelevanceScoringInput } from "../../../relevance";

export type GoldenSetCategory =
  | "high"
  | "medium"
  | "low"
  | "ignore"
  | "dataset"
  | "repository"
  | "expedition"
  | "opportunity";

export type RelevanceGoldenFixtureItem = {
  id: string;
  title: string;
  summary: string | null;
  signalType: string;
  source: string | null;
  url: string;
  publishedAt?: string | null;
  keywords: readonly string[];
  technologies: readonly string[];
  organizations: readonly string[];
  expectedDomains: readonly string[];
  expectedTechnologies: readonly string[];
  expectedBand: RelevanceBand;
  expectedScore: number;
  humanScore: number;
  humanConfidence: number;
  categories: readonly GoldenSetCategory[];
  notes: string;
};

export type GoldenSetValidationResult =
  | { ok: true; items: readonly RelevanceGoldenFixtureItem[]; warnings: readonly string[] }
  | { ok: false; issues: readonly string[] };

export type EvaluatedRelevanceRecord = {
  fixtureId: string;
  provider: "deterministic" | "nvidia" | "openai" | "human" | string;
  finalScore: number;
  band: RelevanceBand;
  domains: readonly string[];
  technologies: readonly string[];
  humanScore?: number;
  humanConfidence?: number;
  requestMetadata?: {
    durationMs?: number;
    tokenUsage?: {
      promptTokens?: number;
      completionTokens?: number;
      totalTokens?: number;
    };
  };
};

export type ProviderPricing = {
  inputPerMillionTokens?: number;
  outputPerMillionTokens?: number;
  totalPerMillionTokens?: number;
};

export type ProviderPricingTable = Record<string, ProviderPricing>;

export type AgreementMetric = {
  compared: number;
  scoreMeanAbsoluteDelta: number | null;
  scoreWithinToleranceRate: number | null;
  bandAgreementRate: number | null;
};

export type TechnologyTagMetrics = {
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  precision: number | null;
  recall: number | null;
  f1: number | null;
};

export type EvaluationThresholds = {
  highRelevanceRecall: number;
  irrelevantItemPrecision: number;
  domainClassificationAccuracy: number;
  technologyTagF1: number;
  scoreMeanAbsoluteError: number;
};

export type ThresholdResult = {
  metric: keyof EvaluationThresholds;
  actual: number | null;
  threshold: number;
  passed: boolean;
  direction: "gte" | "lte";
};

export type RelevanceEvaluationReport = {
  fixtureCount: number;
  evaluatedCount: number;
  highRelevanceRecall: number | null;
  irrelevantItemPrecision: number | null;
  domainClassificationAccuracy: number | null;
  technologyTagMetrics: TechnologyTagMetrics;
  scoreMeanAbsoluteError: number | null;
  nvidiaOpenAiAgreement: AgreementMetric;
  nvidiaHumanAgreement: AgreementMetric;
  averageCostPer1000Signals: number | null;
  averageProcessingTimeMs: number | null;
  thresholds: readonly ThresholdResult[];
  passedThresholds: boolean;
  records: readonly EvaluatedRelevanceRecord[];
};

export type DeterministicGoldenSetEvaluationOptions = {
  thresholds?: Partial<EvaluationThresholds>;
  providerRecords?: readonly EvaluatedRelevanceRecord[];
  pricing?: ProviderPricingTable;
};

export type ConsoleReportFormat = "text" | "json" | "markdown";

export type SignalInputFromFixture = RelevanceScoringInput & {
  signalId: string;
};
