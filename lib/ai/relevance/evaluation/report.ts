import type { RelevanceEvaluationReport, ThresholdResult } from "./types";

function percent(value: number | null) {
  return value === null ? "n/a" : `${(value * 100).toFixed(1)}%`;
}

function numberValue(value: number | null, digits = 2) {
  return value === null ? "n/a" : value.toFixed(digits);
}

function money(value: number | null) {
  return value === null ? "n/a" : `$${value.toFixed(4)}`;
}

function thresholdLine(result: ThresholdResult) {
  const actual =
    result.metric === "scoreMeanAbsoluteError"
      ? numberValue(result.actual)
      : percent(result.actual);
  const threshold =
    result.metric === "scoreMeanAbsoluteError"
      ? result.threshold.toFixed(2)
      : percent(result.threshold);
  const operator = result.direction === "gte" ? ">=" : "<=";
  return `${result.passed ? "PASS" : "FAIL"} ${result.metric}: ${actual} ${operator} ${threshold}`;
}

export function formatEvaluationReport(report: RelevanceEvaluationReport) {
  return [
    "SignalAtlas relevance evaluation",
    "",
    `Fixtures: ${report.fixtureCount}`,
    `Evaluated offline: ${report.evaluatedCount}`,
    "",
    "Metrics:",
    `- High-relevance recall: ${percent(report.highRelevanceRecall)}`,
    `- Irrelevant-item precision: ${percent(report.irrelevantItemPrecision)}`,
    `- Domain classification accuracy: ${percent(report.domainClassificationAccuracy)}`,
    `- Technology precision: ${percent(report.technologyTagMetrics.precision)}`,
    `- Technology recall: ${percent(report.technologyTagMetrics.recall)}`,
    `- Technology F1: ${percent(report.technologyTagMetrics.f1)}`,
    `- Score MAE: ${numberValue(report.scoreMeanAbsoluteError)}`,
    `- NVIDIA/OpenAI agreement: ${percent(report.nvidiaOpenAiAgreement.scoreWithinToleranceRate)}`,
    `- NVIDIA/human agreement: ${percent(report.nvidiaHumanAgreement.scoreWithinToleranceRate)}`,
    `- Average cost per 1,000 signals: ${money(report.averageCostPer1000Signals)}`,
    `- Average processing time: ${numberValue(report.averageProcessingTimeMs)} ms`,
    "",
    "Thresholds:",
    ...report.thresholds.map((result) => `- ${thresholdLine(result)}`),
    "",
    `Overall: ${report.passedThresholds ? "PASS" : "FAIL"}`,
  ].join("\n");
}

export function formatEvaluationReportMarkdown(report: RelevanceEvaluationReport) {
  const rows = [
    ["High-relevance recall", percent(report.highRelevanceRecall)],
    ["Irrelevant-item precision", percent(report.irrelevantItemPrecision)],
    ["Domain classification accuracy", percent(report.domainClassificationAccuracy)],
    ["Technology precision", percent(report.technologyTagMetrics.precision)],
    ["Technology recall", percent(report.technologyTagMetrics.recall)],
    ["Technology F1", percent(report.technologyTagMetrics.f1)],
    ["Score MAE", numberValue(report.scoreMeanAbsoluteError)],
    ["NVIDIA/OpenAI agreement", percent(report.nvidiaOpenAiAgreement.scoreWithinToleranceRate)],
    ["NVIDIA/human agreement", percent(report.nvidiaHumanAgreement.scoreWithinToleranceRate)],
    ["Average cost per 1,000 signals", money(report.averageCostPer1000Signals)],
    ["Average processing time", `${numberValue(report.averageProcessingTimeMs)} ms`],
  ];

  return [
    "# SignalAtlas Relevance Evaluation",
    "",
    `Fixtures: ${report.fixtureCount}`,
    `Evaluated offline: ${report.evaluatedCount}`,
    "",
    "| Metric | Value |",
    "| --- | ---: |",
    ...rows.map(([metric, value]) => `| ${metric} | ${value} |`),
    "",
    "## Thresholds",
    "",
    ...report.thresholds.map((result) => `- ${thresholdLine(result)}`),
    "",
    `Overall: **${report.passedThresholds ? "PASS" : "FAIL"}**`,
  ].join("\n");
}
