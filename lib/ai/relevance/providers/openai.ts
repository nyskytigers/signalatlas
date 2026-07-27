import { normalizeAssessmentInput } from "../normalize";
import { validateProviderAssessment } from "../schema";
import type {
  ProviderAssessmentWithMetadata,
  RelevanceAssessmentInput,
  RelevanceAssessmentProvider,
  RelevanceAssessmentRequestOptions,
} from "../types";
import { RELEVANCE_DIMENSIONS } from "../../../relevance";
import {
  OpenAIReferenceConfigurationError,
  OpenAIReferenceDisabledError,
  OpenAIReferenceAuthenticationError,
  OpenAIReferenceAuthorizationError,
  OpenAIReferenceEvaluatorError,
  OpenAIReferenceHttpError,
  OpenAIReferenceInvalidResponseError,
  OpenAIReferenceModelUnavailableError,
  OpenAIReferenceRateLimitError,
  OpenAIReferenceSchemaValidationError,
  OpenAIReferenceTimeoutError,
  type OpenAIReferenceHttpErrorMetadata,
} from "../errors";

export const OPENAI_REFERENCE_EVALUATOR_PROVIDER_VERSION = "1.0.0";
export const OPENAI_REFERENCE_EVALUATOR_PROMPT_VERSION = "1.0.0";

export const OPENAI_REFERENCE_EVALUATOR_PROFILE = {
  provider: "openai",
  model: "gpt-5.6-luna",
  baseUrl: "https://api.openai.com/v1",
  timeoutMs: 15000,
  maxRetries: 1,
  maxBatchSize: 10,
  confidenceThreshold: 0.65,
  maxOutputTokens: 1600,
} as const;

export const OPENAI_REFERENCE_EVALUATOR_LIMITS = {
  minTimeoutMs: 100,
  maxTimeoutMs: 120000,
  maxRetries: 5,
  minBatchSize: 1,
  maxBatchSize: 10,
} as const;

type FetchLike = (
  input: string,
  init: {
    method: "POST";
    headers: Record<string, string>;
    body: string;
    signal: AbortSignal;
  }
) => Promise<Response>;

type OpenAIReferenceEvaluatorConfig = {
  enabled: boolean;
  apiKey: string | null;
  model: string;
  baseUrl: string;
  timeoutMs: number;
  maxRetries: number;
  maxBatchSize: number;
  confidenceThreshold: number;
};

type OpenAIProviderFactoryOptions = {
  fetch?: FetchLike;
};

function parseBoolean(value: string | undefined) {
  return value === "true";
}

function parseInteger(
  value: string | undefined,
  fallback: number,
  name: string,
  options: { min: number; max: number }
) {
  if (value == null || value.trim() === "") return fallback;

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < options.min || parsed > options.max) {
    throw new OpenAIReferenceConfigurationError(
      `${name} must be an integer between ${options.min} and ${options.max}.`
    );
  }

  return parsed;
}

function parseNumber(
  value: string | undefined,
  fallback: number,
  name: string,
  options: { min: number; max: number }
) {
  if (value == null || value.trim() === "") return fallback;

  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < options.min || parsed > options.max) {
    throw new OpenAIReferenceConfigurationError(
      `${name} must be a finite number between ${options.min} and ${options.max}.`
    );
  }

  return parsed;
}

export function getOpenAIReferenceEvaluatorConfig(
  env: Record<string, string | undefined> = process.env
): OpenAIReferenceEvaluatorConfig {
  const enabled = parseBoolean(env.OPENAI_REFERENCE_EVALUATOR_ENABLED);
  const configuredModel = env.OPENAI_REFERENCE_EVALUATOR_MODEL;
  const config = {
    enabled,
    apiKey: env.OPENAI_API_KEY?.trim() || null,
    model:
      configuredModel === undefined
        ? OPENAI_REFERENCE_EVALUATOR_PROFILE.model
        : configuredModel.trim(),
    baseUrl:
      env.OPENAI_REFERENCE_EVALUATOR_BASE_URL?.trim() || OPENAI_REFERENCE_EVALUATOR_PROFILE.baseUrl,
    timeoutMs: parseInteger(
      env.OPENAI_REFERENCE_EVALUATOR_TIMEOUT_MS,
      OPENAI_REFERENCE_EVALUATOR_PROFILE.timeoutMs,
      "OPENAI_REFERENCE_EVALUATOR_TIMEOUT_MS",
      {
        min: OPENAI_REFERENCE_EVALUATOR_LIMITS.minTimeoutMs,
        max: OPENAI_REFERENCE_EVALUATOR_LIMITS.maxTimeoutMs,
      }
    ),
    maxRetries: parseInteger(
      env.OPENAI_REFERENCE_EVALUATOR_MAX_RETRIES,
      OPENAI_REFERENCE_EVALUATOR_PROFILE.maxRetries,
      "OPENAI_REFERENCE_EVALUATOR_MAX_RETRIES",
      { min: 0, max: OPENAI_REFERENCE_EVALUATOR_LIMITS.maxRetries }
    ),
    maxBatchSize: parseInteger(
      env.OPENAI_REFERENCE_EVALUATOR_MAX_BATCH_SIZE,
      OPENAI_REFERENCE_EVALUATOR_PROFILE.maxBatchSize,
      "OPENAI_REFERENCE_EVALUATOR_MAX_BATCH_SIZE",
      {
        min: OPENAI_REFERENCE_EVALUATOR_LIMITS.minBatchSize,
        max: OPENAI_REFERENCE_EVALUATOR_LIMITS.maxBatchSize,
      }
    ),
    confidenceThreshold: parseNumber(
      env.OPENAI_REFERENCE_EVALUATOR_CONFIDENCE_THRESHOLD,
      OPENAI_REFERENCE_EVALUATOR_PROFILE.confidenceThreshold,
      "OPENAI_REFERENCE_EVALUATOR_CONFIDENCE_THRESHOLD",
      { min: 0, max: 1 }
    ),
  };

  if (!config.enabled) return config;
  if (!config.model) {
    throw new OpenAIReferenceConfigurationError(
      "OPENAI_REFERENCE_EVALUATOR_MODEL is required when OpenAI reference evaluation is enabled."
    );
  }
  if (!config.apiKey) {
    throw new OpenAIReferenceConfigurationError(
      "OPENAI_API_KEY is required when OpenAI reference evaluation is enabled."
    );
  }

  return config;
}

function retryAfterMs(value: string | null) {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 30000);

  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return Math.min(Math.max(date.getTime() - Date.now(), 0), 30000);
}

function transientStatus(status: number) {
  return [408, 429, 500, 502, 503, 504].includes(status);
}

function delayMs(attempt: number, retryAfter: number | null) {
  if (retryAfter != null) return retryAfter;
  return Math.min(250 * 2 ** attempt, 2000);
}

function sleep(ms: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isAbortError(error: unknown) {
  return error instanceof Error && error.name === "AbortError";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requestUrl(baseUrl: string) {
  return `${baseUrl.replace(/\/+$/, "")}/responses`;
}

function buildReferenceEvaluatorInstructions() {
  return [
    "You are an optional SignalAtlas reference evaluator.",
    `Prompt version: ${OPENAI_REFERENCE_EVALUATOR_PROMPT_VERSION}.`,
    "Assess the normalized Signal conservatively. Do not invent evidence.",
    "Return only the schema fields requested by the Structured Outputs contract.",
    "The application, not you, calculates the final weighted score and score band.",
    "Score each dimension from 0 to 100.",
    "Use confidence from 0 to 1 for your own assessment certainty.",
    "Keep explanations concise and based only on supplied fields.",
  ].join("\n");
}

function assessmentSchema() {
  const dimensionScores = Object.fromEntries(
    RELEVANCE_DIMENSIONS.map((dimension) => [
      dimension,
      { type: "number", minimum: 0, maximum: 100 },
    ])
  );
  const dimensionExplanations = Object.fromEntries(
    RELEVANCE_DIMENSIONS.map((dimension) => [
      dimension,
      {
        type: "array",
        items: { type: "string", maxLength: 240 },
        maxItems: 4,
      },
    ])
  );

  return {
    type: "object",
    additionalProperties: false,
    required: [
      "provider",
      "model",
      "providerVersion",
      "promptVersion",
      "domains",
      "technologies",
      "dimensionScores",
      "confidence",
      "explanation",
      "dimensionExplanations",
      "warnings",
    ],
    properties: {
      provider: { type: "string", enum: ["openai"] },
      model: { type: "string", maxLength: 160 },
      providerVersion: { type: "string", maxLength: 80 },
      promptVersion: { type: "string", maxLength: 80 },
      domains: {
        type: "array",
        maxItems: 12,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["domain", "confidence", "evidence"],
          properties: {
            domain: {
              type: "string",
              enum: [
                "marineArchaeology",
                "underwaterRobotics",
                "xrHci",
                "digitalHeritage",
                "oceanMapping",
                "conservation",
              ],
            },
            confidence: { type: "number", minimum: 0, maximum: 1 },
            evidence: {
              type: "array",
              items: { type: "string", maxLength: 240 },
              maxItems: 6,
            },
          },
        },
      },
      technologies: {
        type: "array",
        maxItems: 12,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["technology", "confidence", "evidence"],
          properties: {
            technology: { type: "string", maxLength: 120 },
            confidence: { type: "number", minimum: 0, maximum: 1 },
            evidence: {
              type: "array",
              items: { type: "string", maxLength: 240 },
              maxItems: 6,
            },
          },
        },
      },
      dimensionScores: {
        type: "object",
        additionalProperties: false,
        required: [...RELEVANCE_DIMENSIONS],
        properties: dimensionScores,
      },
      confidence: { type: "number", minimum: 0, maximum: 1 },
      explanation: { type: "string", maxLength: 1200 },
      dimensionExplanations: {
        type: "object",
        additionalProperties: false,
        required: [...RELEVANCE_DIMENSIONS],
        properties: dimensionExplanations,
      },
      warnings: {
        type: "array",
        items: { type: "string", maxLength: 240 },
        maxItems: 10,
      },
    },
  };
}

function outputTextFromResponsesApi(value: unknown) {
  if (!isRecord(value)) return null;
  if (!Array.isArray(value.output)) return null;

  for (const output of value.output) {
    if (!isRecord(output) || output.type !== "message" || !Array.isArray(output.content)) continue;
    for (const content of output.content) {
      if (!isRecord(content)) continue;
      if (content.type === "output_text" && typeof content.text === "string") return content.text;
      if (content.type === "refusal") {
        throw new OpenAIReferenceInvalidResponseError("OpenAI reference evaluator refused the request.");
      }
    }
  }

  return null;
}

function validateResponseStatus(value: unknown) {
  if (!isRecord(value)) {
    throw new OpenAIReferenceInvalidResponseError("OpenAI reference evaluator response was not an object.");
  }
  if (value.status === "completed") return;
  if (value.status === "incomplete") {
    throw new OpenAIReferenceInvalidResponseError("OpenAI reference evaluator returned an incomplete response.");
  }
  if (typeof value.status === "string") {
    throw new OpenAIReferenceInvalidResponseError(
      `OpenAI reference evaluator returned status ${value.status}.`
    );
  }
  throw new OpenAIReferenceInvalidResponseError("OpenAI reference evaluator response did not include a status.");
}

function safeProviderErrorField(value: unknown) {
  return typeof value === "string" ? value : null;
}

async function sanitizedHttpErrorMetadata(
  response: Response
): Promise<OpenAIReferenceHttpErrorMetadata> {
  let providerError: OpenAIReferenceHttpErrorMetadata["error"] = {
    type: null,
    code: null,
    param: null,
    message: null,
  };

  try {
    const body = await response.json();
    if (isRecord(body) && isRecord(body.error)) {
      providerError = {
        type: safeProviderErrorField(body.error.type),
        code: safeProviderErrorField(body.error.code),
        param: safeProviderErrorField(body.error.param),
        message: safeProviderErrorField(body.error.message),
      };
    }
  } catch {
    // Error bodies are optional. Raw bodies are never retained.
  }

  return {
    status: response.status,
    error: providerError,
    requestId: response.headers.get("x-request-id"),
  };
}

async function errorForHttpResponse(response: Response) {
  const httpMetadata = await sanitizedHttpErrorMetadata(response);

  if (response.status === 401) return new OpenAIReferenceAuthenticationError(httpMetadata);
  if (response.status === 403) return new OpenAIReferenceAuthorizationError(httpMetadata);

  if (
    httpMetadata.error.code === "model_not_found" ||
    httpMetadata.error.code === "model_not_available"
  ) {
    return new OpenAIReferenceModelUnavailableError(httpMetadata);
  }

  const retryAfter =
    response.status === 429 ? retryAfterMs(response.headers.get("retry-after")) : null;
  const retryable = transientStatus(response.status);
  return response.status === 429
    ? new OpenAIReferenceRateLimitError(
        "OpenAI reference evaluator request was rate limited.",
        retryAfter,
        httpMetadata
      )
    : new OpenAIReferenceHttpError(
        httpMetadata,
        `OpenAI reference evaluator request failed with HTTP ${response.status}.`,
        retryable
      );
}

function tokenUsageFrom(value: unknown) {
  if (!isRecord(value) || !isRecord(value.usage)) return undefined;

  return {
    promptTokens: typeof value.usage.input_tokens === "number" ? value.usage.input_tokens : undefined,
    completionTokens:
      typeof value.usage.output_tokens === "number" ? value.usage.output_tokens : undefined,
    totalTokens: typeof value.usage.total_tokens === "number" ? value.usage.total_tokens : undefined,
  };
}

function parseAssessmentText(text: string) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new OpenAIReferenceInvalidResponseError(
      error instanceof Error ? `Invalid JSON response: ${error.message}` : "Invalid JSON response."
    );
  }

  const validated = validateProviderAssessment(parsed, { expectedProvider: "openai" });
  if (!validated.ok) throw new OpenAIReferenceSchemaValidationError(validated.issues);
  return validated.value;
}

function responseBody(input: RelevanceAssessmentInput, model: string) {
  const normalizedInput = normalizeAssessmentInput(input);

  return {
    model,
    input: [
      {
        role: "developer",
        content: [{ type: "input_text", text: buildReferenceEvaluatorInstructions() }],
      },
      {
        role: "user",
        content: [{ type: "input_text", text: JSON.stringify(normalizedInput) }],
      },
    ],
    text: {
      format: {
        type: "json_schema",
        name: "signalatlas_reference_assessment",
        strict: true,
        schema: assessmentSchema(),
      },
    },
    max_output_tokens: OPENAI_REFERENCE_EVALUATOR_PROFILE.maxOutputTokens,
    store: false,
  };
}

export function createOpenAIReferenceEvaluatorProvider(
  env: Record<string, string | undefined> = process.env,
  options: OpenAIProviderFactoryOptions = {}
): RelevanceAssessmentProvider {
  const config = getOpenAIReferenceEvaluatorConfig(env);
  const fetchImpl = options.fetch ?? fetch;

  return {
    provider: "openai",
    model: config.model,
    version: OPENAI_REFERENCE_EVALUATOR_PROVIDER_VERSION,
    promptVersion: OPENAI_REFERENCE_EVALUATOR_PROMPT_VERSION,

    async assess(
      input: RelevanceAssessmentInput,
      requestOptions: RelevanceAssessmentRequestOptions = {}
    ): Promise<ProviderAssessmentWithMetadata> {
      if (!config.enabled) throw new OpenAIReferenceDisabledError();
      if (!config.apiKey) {
        throw new OpenAIReferenceConfigurationError("OpenAI reference evaluator is misconfigured.");
      }

      const timeoutMs = requestOptions.timeoutMs ?? config.timeoutMs;
      const maxRetries = requestOptions.maxRetries ?? config.maxRetries;
      if (
        !Number.isInteger(timeoutMs) ||
        timeoutMs < OPENAI_REFERENCE_EVALUATOR_LIMITS.minTimeoutMs ||
        timeoutMs > OPENAI_REFERENCE_EVALUATOR_LIMITS.maxTimeoutMs
      ) {
        throw new OpenAIReferenceConfigurationError("OpenAI reference evaluator timeout is out of range.");
      }
      if (
        !Number.isInteger(maxRetries) ||
        maxRetries < 0 ||
        maxRetries > OPENAI_REFERENCE_EVALUATOR_LIMITS.maxRetries
      ) {
        throw new OpenAIReferenceConfigurationError("OpenAI reference evaluator retry count is out of range.");
      }

      const startedAt = performance.now();
      const deadline = startedAt + timeoutMs;
      let retryCount = 0;
      let lastError: unknown = null;

      for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        const remainingMs = Math.floor(deadline - performance.now());
        if (remainingMs <= 0) throw new OpenAIReferenceTimeoutError();
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), remainingMs);

        try {
          const response = await fetchImpl(requestUrl(config.baseUrl), {
            method: "POST",
            headers: {
              Authorization: `Bearer ${config.apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(responseBody(input, config.model)),
            signal: controller.signal,
          });
          clearTimeout(timeout);

          if (!response.ok) {
            const error = await errorForHttpResponse(response);

            if (error.retryable && attempt < maxRetries) {
              retryCount += 1;
              const retryAfter =
                error instanceof OpenAIReferenceRateLimitError ? error.retryAfterMs : null;
              await sleep(Math.min(delayMs(attempt, retryAfter), Math.max(0, deadline - performance.now())));
              continue;
            }

            throw error;
          }

          let responseJson: unknown;
          try {
            responseJson = (await response.json()) as unknown;
          } catch {
            throw new OpenAIReferenceInvalidResponseError(
              "OpenAI reference evaluator response was not valid JSON."
            );
          }
          validateResponseStatus(responseJson);
          const content = outputTextFromResponsesApi(responseJson);
          if (!content) {
            throw new OpenAIReferenceInvalidResponseError(
              "OpenAI reference evaluator response did not include output text."
            );
          }

          const assessment = parseAssessmentText(content);

          return {
            assessment: {
              ...assessment,
              model: config.model,
              providerVersion: OPENAI_REFERENCE_EVALUATOR_PROVIDER_VERSION,
              promptVersion: OPENAI_REFERENCE_EVALUATOR_PROMPT_VERSION,
            },
            rawResponse: requestOptions.storeRawResponse ? responseJson : null,
            requestMetadata: {
              durationMs: Math.round(performance.now() - startedAt),
              retryCount,
              providerRequestId: response.headers.get("x-request-id") ?? undefined,
              tokenUsage: tokenUsageFrom(responseJson),
            },
          };
        } catch (error) {
          clearTimeout(timeout);
          lastError = isAbortError(error) ? new OpenAIReferenceTimeoutError() : error;

          const retryable =
            lastError instanceof OpenAIReferenceEvaluatorError
              ? lastError.retryable
              : lastError instanceof TypeError;

          if (
            (lastError instanceof OpenAIReferenceRateLimitError ||
              (lastError instanceof OpenAIReferenceHttpError && lastError.retryable) ||
              retryable) &&
            attempt < maxRetries
          ) {
            retryCount += 1;
            const retryAfter =
              lastError instanceof OpenAIReferenceRateLimitError ? lastError.retryAfterMs : null;
            await sleep(Math.min(delayMs(attempt, retryAfter), Math.max(0, deadline - performance.now())));
            continue;
          }

          throw lastError;
        }
      }

      throw lastError instanceof Error
        ? lastError
        : new OpenAIReferenceTimeoutError(
            "OpenAI reference evaluator request retry budget was exhausted."
          );
    },
  };
}
