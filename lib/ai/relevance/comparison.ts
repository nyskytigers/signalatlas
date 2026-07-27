import { prisma } from "../../../db/prisma";
import { calculateDeterministicRelevance } from "../../relevance";
import { OPENAI_REFERENCE_EVALUATOR_PROFILE, getOpenAIReferenceEvaluatorConfig } from "./providers/openai";
import type {
  AssessmentPersistenceClient,
  RelevanceAssessmentSignal,
  StoredAiRelevanceAssessment,
} from "./types";

type AssessmentRecord = {
  id: string;
  signalId: string;
  provider: string;
  model: string;
  providerVersion: string;
  promptVersion: string;
  scoringVersion: string;
  dimensionsJson: unknown;
  domainsJson: unknown;
  technologiesJson: unknown;
  explanation: string | null;
  providerConfidence: number | null;
  normalizedConfidence: number | null;
  finalScore: number | null;
  band: string | null;
  status: string;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: Date;
};

type ComparisonClient = AssessmentPersistenceClient & {
  signal: AssessmentPersistenceClient["signal"] & {
    findMany(args: {
      where: unknown;
      orderBy: unknown;
      take: number;
      select: unknown;
    }): Promise<Array<RelevanceAssessmentSignal & { relevanceAssessments: AssessmentRecord[] }>>;
  };
  signalRelevanceAssessment: AssessmentPersistenceClient["signalRelevanceAssessment"] & {
    findMany(args: {
      where: { signalId: string; provider?: { in: string[] }; status?: string };
      orderBy: unknown;
      take?: number;
    }): Promise<AssessmentRecord[]>;
  };
};

export type RelevanceComparisonAssessment = {
  id: string;
  provider: "nvidia" | "openai";
  model: string;
  status: "success" | "failed";
  finalScore: number | null;
  band: string | null;
  normalizedConfidence: number | null;
  providerConfidence: number | null;
  createdAt: Date;
  errorCode?: string | null;
  domains: readonly string[];
  technologies: readonly string[];
};

export type TaxonomyAgreement = "full" | "partial" | "none" | "unavailable";

export type RelevanceComparison = {
  signalId: string;
  deterministic: {
    finalScore: number;
    band: string;
    domains: readonly string[];
    technologies: readonly string[];
  };
  nvidia: RelevanceComparisonAssessment | null;
  openai: RelevanceComparisonAssessment | null;
  human: null;
  deltas: {
    openaiVsDeterministic: number | null;
    openaiVsNvidia: number | null;
    nvidiaVsDeterministic: number | null;
  };
  taxonomyAgreement: {
    openaiVsDeterministic: TaxonomyAgreement;
    openaiVsNvidia: TaxonomyAgreement;
    nvidiaVsDeterministic: TaxonomyAgreement;
  };
};

export type ReferenceCandidate = {
  signalId: string;
  title: string;
  nvidiaAssessmentId: string;
  nvidiaNormalizedConfidence: number;
};

function normalizedTaxonomy(value: unknown) {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(
      value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.normalize("NFKC").replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .map((item) => item.toLowerCase().replace(/[^a-z0-9]+/g, ""))
    )
  ).sort((a, b) => a.localeCompare(b));
}

function isValidStoredScore(value: number | null, min: number, max: number) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function asComparisonAssessment(record: AssessmentRecord | null): RelevanceComparisonAssessment | null {
  if (!record) return null;
  if (record.provider !== "nvidia" && record.provider !== "openai") return null;
  if (!isValidStoredScore(record.finalScore, 0, 100)) return null;
  if (
    (record.normalizedConfidence !== null && !isValidStoredScore(record.normalizedConfidence, 0, 1)) ||
    (record.providerConfidence !== null && !isValidStoredScore(record.providerConfidence, 0, 1))
  ) {
    return null;
  }

  return {
    id: record.id,
    provider: record.provider,
    model: record.model,
    status: record.status === "success" ? "success" : "failed",
    finalScore: record.finalScore,
    band: record.band,
    normalizedConfidence: record.normalizedConfidence,
    providerConfidence: record.providerConfidence,
    createdAt: record.createdAt,
    errorCode: record.errorCode,
    domains: normalizedTaxonomy(record.domainsJson),
    technologies: normalizedTaxonomy(record.technologiesJson),
  };
}

function latestByProvider(records: AssessmentRecord[], provider: "nvidia" | "openai") {
  return records.find((record) => record.provider === provider) ?? null;
}

function delta(a: number | null | undefined, b: number | null | undefined) {
  return typeof a === "number" && Number.isFinite(a) && typeof b === "number" && Number.isFinite(b)
    ? a - b
    : null;
}

export function taxonomyAgreementFor(
  left: { domains: readonly string[]; technologies: readonly string[] } | null,
  right: { domains: readonly string[]; technologies: readonly string[] } | null
): TaxonomyAgreement {
  if (!left || !right) return "unavailable";
  const leftValues = new Set([...left.domains, ...left.technologies]);
  const rightValues = new Set([...right.domains, ...right.technologies]);
  const intersection = [...leftValues].filter((value) => rightValues.has(value));
  const equal =
    leftValues.size === rightValues.size &&
    intersection.length === leftValues.size;
  if (equal) return "full";
  return intersection.length > 0 ? "partial" : "none";
}

export async function getSignalRelevanceComparison(
  signalId: string,
  client: ComparisonClient = prisma as unknown as ComparisonClient
): Promise<RelevanceComparison> {
  const signal = await client.signal.findUnique({
    where: { id: signalId },
    select: {
      id: true,
      title: true,
      summary: true,
      canonicalUrl: true,
      signalType: true,
      sourceName: true,
      publishedAt: true,
      technologies: true,
      organizations: true,
      researchers: true,
      domains: true,
      keywords: true,
      raw: true,
    },
  });

  if (!signal) throw new Error(`Signal not found: ${signalId}`);

  const deterministic = calculateDeterministicRelevance({
    title: signal.title,
    summary: signal.summary,
    signalType: signal.signalType,
    sourceName: signal.sourceName,
    canonicalUrl: signal.canonicalUrl,
    publishedAt: signal.publishedAt,
    technologies: signal.technologies,
    organizations: signal.organizations,
    researchers: signal.researchers,
    domains: signal.domains,
    keywords: signal.keywords,
    raw: signal.raw,
  });
  const records = await client.signalRelevanceAssessment.findMany({
    where: { signalId, provider: { in: ["nvidia", "openai"] }, status: "success" },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
  });
  const nvidia = asComparisonAssessment(latestByProvider(records, "nvidia"));
  const openai = asComparisonAssessment(latestByProvider(records, "openai"));

  return {
    signalId,
    deterministic: {
      finalScore: deterministic.finalScore,
      band: deterministic.band,
      domains: normalizedTaxonomy(signal.domains),
      technologies: normalizedTaxonomy(signal.technologies),
    },
    nvidia,
    openai,
    human: null,
    deltas: {
      openaiVsDeterministic: delta(openai?.finalScore, deterministic.finalScore),
      openaiVsNvidia: delta(openai?.finalScore, nvidia?.finalScore),
      nvidiaVsDeterministic: delta(nvidia?.finalScore, deterministic.finalScore),
    },
    taxonomyAgreement: {
      openaiVsDeterministic: taxonomyAgreementFor(openai, {
        domains: normalizedTaxonomy(signal.domains),
        technologies: normalizedTaxonomy(signal.technologies),
      }),
      openaiVsNvidia: taxonomyAgreementFor(openai, nvidia),
      nvidiaVsDeterministic: taxonomyAgreementFor(nvidia, {
        domains: normalizedTaxonomy(signal.domains),
        technologies: normalizedTaxonomy(signal.technologies),
      }),
    },
  };
}

export async function selectOpenAIReferenceCandidates(
  options: {
    limit?: number;
    confidenceThreshold?: number;
    client?: ComparisonClient;
  } = {}
): Promise<ReferenceCandidate[]> {
  const config = getOpenAIReferenceEvaluatorConfig();
  const client = options.client ?? (prisma as unknown as ComparisonClient);
  const requestedLimit = options.limit ?? config.maxBatchSize;
  if (!Number.isInteger(requestedLimit) || requestedLimit < 1) {
    throw new Error("limit must be a positive integer.");
  }
  const limit = Math.min(
    requestedLimit,
    OPENAI_REFERENCE_EVALUATOR_PROFILE.maxBatchSize
  );
  const confidenceThreshold =
    options.confidenceThreshold ?? config.confidenceThreshold;

  if (
    typeof confidenceThreshold !== "number" ||
    !Number.isFinite(confidenceThreshold) ||
    confidenceThreshold < 0 ||
    confidenceThreshold > 1
  ) {
    throw new Error("confidenceThreshold must be between 0 and 1.");
  }

  const rows = await client.signal.findMany({
    where: {
      relevanceAssessments: {
        some: { provider: "nvidia", status: "success" },
      },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take: limit * 5,
    select: {
      id: true,
      title: true,
      summary: true,
      canonicalUrl: true,
      signalType: true,
      sourceName: true,
      publishedAt: true,
      technologies: true,
      organizations: true,
      researchers: true,
      domains: true,
      keywords: true,
      raw: true,
      relevanceAssessments: {
        where: { provider: "nvidia", status: "success" },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  return rows
    .map((row) => {
      const assessment = row.relevanceAssessments[0];
      if (!assessment) return null;
      const confidence = assessment.normalizedConfidence;
      if (typeof confidence !== "number" || confidence >= confidenceThreshold) return null;

      return {
        signalId: row.id,
        title: row.title,
        nvidiaAssessmentId: assessment.id,
        nvidiaNormalizedConfidence: confidence,
      } satisfies ReferenceCandidate;
    })
    .filter((candidate): candidate is ReferenceCandidate => candidate !== null)
    .slice(0, limit);
}

export function comparisonSummaryFor(
  result: StoredAiRelevanceAssessment,
  comparison: RelevanceComparison
) {
  return {
    status: result.status,
    assessmentId: result.id,
    signalId: result.signalId,
    provider: result.provider,
    model: result.model,
    finalScore: result.finalScore,
    band: result.band,
    normalizedConfidence: result.normalizedConfidence,
    deterministicFinalScore: comparison.deterministic.finalScore,
    nvidiaFinalScore: comparison.nvidia?.finalScore ?? null,
    openaiVsDeterministic: comparison.deltas.openaiVsDeterministic,
    openaiVsNvidia: comparison.deltas.openaiVsNvidia,
  };
}
