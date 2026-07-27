import { readFileSync } from "node:fs";
import type { RelevanceBand } from "../../../relevance";
import type {
  GoldenSetCategory,
  GoldenSetValidationResult,
  RelevanceGoldenFixtureItem,
  SignalInputFromFixture,
} from "./types";

const VALID_BANDS = new Set<RelevanceBand>(["HIGH", "MEDIUM", "LOW", "IGNORE"]);
const VALID_CATEGORIES = new Set<GoldenSetCategory>([
  "high",
  "medium",
  "low",
  "ignore",
  "dataset",
  "repository",
  "expedition",
  "opportunity",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown) {
  return typeof value === "string" && value.trim().length > 0;
}

function stringArray(value: unknown) {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function score(value: unknown, min: number, max: number) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function validateFixtureItem(value: unknown, index: number) {
  const issues: string[] = [];
  if (!isRecord(value)) return { issues: [`item ${index} must be an object.`] };

  for (const field of ["id", "title", "signalType", "url", "notes"] as const) {
    if (!nonEmptyString(value[field])) issues.push(`${field} is required for item ${index}.`);
  }
  if (!(typeof value.summary === "string" || value.summary === null)) {
    issues.push(`summary must be a string or null for item ${index}.`);
  }
  if (!(typeof value.source === "string" || value.source === null)) {
    issues.push(`source must be a string or null for item ${index}.`);
  }
  if (!(typeof value.publishedAt === "string" || value.publishedAt === null || value.publishedAt === undefined)) {
    issues.push(`publishedAt must be a string, null, or omitted for item ${index}.`);
  }
  for (const field of [
    "keywords",
    "technologies",
    "organizations",
    "expectedDomains",
    "expectedTechnologies",
  ] as const) {
    if (!stringArray(value[field])) issues.push(`${field} must be a string array for item ${index}.`);
  }
  if (!stringArray(value.categories)) {
    issues.push(`categories must be a string array for item ${index}.`);
  } else {
    for (const category of value.categories) {
      if (!VALID_CATEGORIES.has(category as GoldenSetCategory)) {
        issues.push(`unknown category ${category} for item ${index}.`);
      }
    }
  }
  if (!VALID_BANDS.has(value.expectedBand as RelevanceBand)) {
    issues.push(`expectedBand is invalid for item ${index}.`);
  }
  if (!score(value.expectedScore, 0, 100)) issues.push(`expectedScore must be 0-100 for item ${index}.`);
  if (!score(value.humanScore, 0, 100)) issues.push(`humanScore must be 0-100 for item ${index}.`);
  if (!score(value.humanConfidence, 0, 1)) {
    issues.push(`humanConfidence must be 0-1 for item ${index}.`);
  }

  return { issues };
}

export function validateGoldenSet(value: unknown): GoldenSetValidationResult {
  if (!Array.isArray(value)) return { ok: false, issues: ["Golden set must be an array."] };

  const issues: string[] = [];
  const ids = new Set<string>();
  for (const [index, item] of value.entries()) {
    const result = validateFixtureItem(item, index);
    issues.push(...result.issues);
    if (isRecord(item) && typeof item.id === "string") {
      if (ids.has(item.id)) issues.push(`Duplicate fixture id: ${item.id}.`);
      ids.add(item.id);
    }
  }

  if (issues.length) return { ok: false, issues };
  return {
    ok: true,
    items: [...(value as RelevanceGoldenFixtureItem[])].sort((a, b) => a.id.localeCompare(b.id)),
    warnings: [],
  };
}

export function loadGoldenSet(path: string) {
  const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
  const validated = validateGoldenSet(parsed);
  if (!validated.ok) {
    throw new Error(`Invalid relevance golden set:\n${validated.issues.join("\n")}`);
  }
  return validated.items;
}

export function fixtureToSignalInput(item: RelevanceGoldenFixtureItem): SignalInputFromFixture {
  return {
    signalId: item.id,
    title: item.title,
    summary: item.summary,
    signalType: item.signalType,
    sourceName: item.source,
    canonicalUrl: item.url,
    githubRepositoryUrl: item.signalType === "REPOSITORY" ? item.url : null,
    datasetUrl: item.signalType === "DATASET" ? item.url : null,
    publishedAt: item.publishedAt ?? null,
    domains: item.expectedDomains,
    technologies: item.technologies,
    organizations: item.organizations,
    keywords: item.keywords,
  };
}
