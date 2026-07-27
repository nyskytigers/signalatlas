import assert from "node:assert/strict";
import {
  assessSignalWithNvidia,
  assessSignalWithOpenAIReference,
  buildNvidiaRelevancePrompt,
  createOpenAIReferenceEvaluatorProvider,
  createNvidiaRelevanceProvider,
  getOpenAIReferenceEvaluatorConfig,
  getSignalRelevanceComparison,
  getNvidiaRelevanceConfig,
  normalizeAssessmentInput,
  normalizeProviderAssessment,
  NvidiaConfigurationError,
  NvidiaProviderDisabledError,
  NvidiaSchemaValidationError,
  OpenAIReferenceConfigurationError,
  OpenAIReferenceDisabledError,
  OpenAIReferenceAuthenticationError,
  OpenAIReferenceHttpError,
  OpenAIReferenceModelUnavailableError,
  OpenAIReferenceInvalidResponseError,
  RelevanceProviderIdentityError,
  OpenAIReferenceSchemaValidationError,
  selectOpenAIReferenceCandidates,
  taxonomyAgreementFor,
  validateProviderAssessment,
  validateProviderJsonText,
  type AssessmentPersistenceClient,
  type ProviderRelevanceAssessment,
  type RelevanceAssessmentInput,
  type RelevanceAssessmentProvider,
  type SignalRelevanceAssessmentCreateInput,
  type StoredAssessmentRecord,
} from "../lib/ai/relevance";
import { DEFAULT_RELEVANCE_WEIGHTS, RELEVANCE_DIMENSIONS, scoreToBand } from "../lib/relevance";

type TestFn = () => void | Promise<void>;
const tests: Array<{ name: string; fn: TestFn }> = [];

function test(name: string, fn: TestFn) {
  tests.push({ name, fn });
}

const validDimensions = {
  researchRelevance: 80,
  novelty: 60,
  technologyImpact: 70,
  portfolioUsefulness: 50,
  graduateValue: 40,
  communityAttention: 20,
};

function validProviderAssessment(
  overrides: Partial<ProviderRelevanceAssessment> = {}
): ProviderRelevanceAssessment {
  return {
    provider: "nvidia",
    model: "test-model",
    providerVersion: "1.0.0",
    promptVersion: "1.0.0",
    domains: [
      {
        domain: "marineArchaeology",
        confidence: 0.9,
        evidence: ["structured domain"],
      },
    ],
    technologies: [
      {
        technology: "neural radiance fields",
        confidence: 0.8,
        evidence: ["technology alias"],
      },
    ],
    dimensionScores: validDimensions,
    confidence: 0.9,
    explanation: "Relevant marine archaeology signal with reusable technology.",
    dimensionExplanations: {
      researchRelevance: ["Marine archaeology context."],
      novelty: ["Observable release language."],
      technologyImpact: ["Uses canonical technology."],
      portfolioUsefulness: ["Could support a student prototype."],
      graduateValue: ["Research context is present."],
      communityAttention: ["Limited supplied attention evidence."],
    },
    warnings: [],
    ...overrides,
  };
}

function validResponseText(overrides: Partial<ProviderRelevanceAssessment> = {}) {
  return JSON.stringify(validProviderAssessment(overrides));
}

function response(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}

function completion(content: string) {
  return {
    choices: [{ message: { content } }],
    usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
  };
}

function responsesOutput(content: string, status = "completed") {
  return {
    status,
    output: [
      {
        type: "message",
        content: [{ type: "output_text", text: content }],
      },
    ],
    usage: { input_tokens: 11, output_tokens: 22, total_tokens: 33 },
  };
}

const input: RelevanceAssessmentInput = {
  signalId: "sig_1",
  title: "Underwater archaeology NeRF dataset",
  summary: "A new shipwreck reconstruction dataset with a GitHub repository.",
  signalType: "DATASET",
  sourceName: "OpenHeritage3D",
  canonicalUrl: "https://example.com/signal",
  publishedAt: "2026-06-01T00:00:00.000Z",
  domains: ["marine archaeology"],
  technologies: ["neural radiance fields"],
  organizations: ["OpenHeritage3D"],
  raw: { secret: "do-not-send" },
};

test("provider disabled by default", () => {
  const provider = createNvidiaRelevanceProvider({});
  assert.equal(provider.model, "disabled");
  assert.rejects(() => provider.assess(input), NvidiaProviderDisabledError);
});

test("enabled provider validates required configuration", () => {
  assert.throws(
    () => getNvidiaRelevanceConfig({ NVIDIA_RELEVANCE_ENABLED: "true" }),
    NvidiaConfigurationError
  );
  assert.throws(
    () =>
      getNvidiaRelevanceConfig({
        NVIDIA_RELEVANCE_ENABLED: "true",
        NVIDIA_API_KEY: "key",
      }),
    NvidiaConfigurationError
  );
});

test("OpenAI reference evaluator is disabled by default and validates configuration", () => {
  const provider = createOpenAIReferenceEvaluatorProvider({});
  assert.equal(provider.model, "gpt-5.6-luna");
  assert.rejects(() => provider.assess(input), OpenAIReferenceDisabledError);

  assert.throws(
    () =>
      getOpenAIReferenceEvaluatorConfig({
        OPENAI_REFERENCE_EVALUATOR_ENABLED: "true",
      }),
    OpenAIReferenceConfigurationError
  );
  assert.throws(
    () =>
      getOpenAIReferenceEvaluatorConfig({
        OPENAI_REFERENCE_EVALUATOR_ENABLED: "true",
        OPENAI_API_KEY: "key",
        OPENAI_REFERENCE_EVALUATOR_MODEL: " ",
      }),
    OpenAIReferenceConfigurationError
  );
  assert.throws(
    () =>
      getOpenAIReferenceEvaluatorConfig({
        OPENAI_REFERENCE_EVALUATOR_TIMEOUT_MS: "99",
      }),
    OpenAIReferenceConfigurationError
  );
  assert.throws(
    () =>
      getOpenAIReferenceEvaluatorConfig({
        OPENAI_REFERENCE_EVALUATOR_MAX_BATCH_SIZE: "11",
      }),
    OpenAIReferenceConfigurationError
  );
  assert.throws(
    () =>
      getOpenAIReferenceEvaluatorConfig({
        OPENAI_REFERENCE_EVALUATOR_CONFIDENCE_THRESHOLD: "1.1",
      }),
    OpenAIReferenceConfigurationError
  );
});

test("timeout and retry configuration parse safely", () => {
  const config = getNvidiaRelevanceConfig({
    NVIDIA_RELEVANCE_ENABLED: "true",
    NVIDIA_API_KEY: "key",
    NVIDIA_RELEVANCE_MODEL: "model",
    NVIDIA_RELEVANCE_TIMEOUT_MS: "5000",
    NVIDIA_RELEVANCE_MAX_RETRIES: "0",
  });

  assert.equal(config.timeoutMs, 5000);
  assert.equal(config.maxRetries, 0);
  assert.throws(() =>
    getNvidiaRelevanceConfig({
      NVIDIA_RELEVANCE_ENABLED: "true",
      NVIDIA_API_KEY: "key",
      NVIDIA_RELEVANCE_MODEL: "model",
      NVIDIA_RELEVANCE_MAX_RETRIES: "-1",
    })
  );
});

test("prompt includes version, dimensions, bounded input, and JSON-only instruction", () => {
  const normalized = normalizeAssessmentInput({
    ...input,
    summary: "x".repeat(5000),
  });
  const prompt = buildNvidiaRelevancePrompt(normalized);

  assert.match(prompt, /Prompt version: 1\.0\.0/);
  assert.match(prompt, /Return JSON only/);
  for (const dimension of RELEVANCE_DIMENSIONS) {
    assert.match(prompt, new RegExp(dimension));
  }
  assert.ok(normalized.summary && normalized.summary.length <= 4000);
  assert.equal(prompt.includes("do-not-send"), false);
});

test("valid provider response passes schema validation", () => {
  const result = validateProviderAssessment(validProviderAssessment());
  assert.equal(result.ok, true);
});

test("shared provider schema validates OpenAI reference assessments", () => {
  const result = validateProviderAssessment(
    validProviderAssessment({
      provider: "openai",
      model: "gpt-5.6-luna",
    }),
    { expectedProvider: "openai" }
  );

  assert.equal(result.ok, true);
});

test("schema rejects missing dimensions, extra fields, invalid scores, and confidence", () => {
  const missingDimension = {
    ...validProviderAssessment(),
    dimensionScores: { ...validDimensions, communityAttention: undefined },
  };
  assert.equal(validateProviderAssessment(missingDimension).ok, false);
  assert.equal(
    validateProviderAssessment({ ...validProviderAssessment(), finalScore: 99 }).ok,
    false
  );
  assert.equal(
    validateProviderAssessment({
      ...validProviderAssessment(),
      dimensionScores: { ...validDimensions, novelty: -1 },
    }).ok,
    false
  );
  assert.equal(
    validateProviderAssessment({
      ...validProviderAssessment(),
      dimensionScores: { ...validDimensions, novelty: 101 },
    }).ok,
    false
  );
  assert.equal(
    validateProviderAssessment({
      ...validProviderAssessment(),
      dimensionScores: { ...validDimensions, novelty: Number.NaN },
    }).ok,
    false
  );
  assert.equal(validateProviderAssessment({ ...validProviderAssessment(), confidence: -0.1 }).ok, false);
  assert.equal(validateProviderAssessment({ ...validProviderAssessment(), confidence: 1.1 }).ok, false);
});

test("schema normalizes duplicate domains and technologies", () => {
  const result = validateProviderAssessment(
    validProviderAssessment({
      domains: [
        { domain: "marineArchaeology", confidence: 0.7, evidence: ["a"] },
        { domain: "marineArchaeology", confidence: 0.9, evidence: ["b"] },
      ],
      technologies: [
        { technology: "NeRF", confidence: 0.7, evidence: ["a"] },
        { technology: "neural radiance fields", confidence: 0.9, evidence: ["b"] },
      ],
    })
  );

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.domains.length, 1);
    assert.deepEqual(result.value.technologies.map((technology) => technology.technology), ["NeRF"]);
  }
});

test("unknown technologies become warnings and are excluded", () => {
  const result = validateProviderAssessment(
    validProviderAssessment({
      technologies: [{ technology: "Imaginary Sensor", confidence: 0.5, evidence: ["title"] }],
    })
  );

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.deepEqual(result.value.technologies, []);
    assert.ok(result.value.warnings.some((warning) => warning.includes("Imaginary Sensor")));
  }
});

test("invalid JSON fails and markdown-wrapped JSON is explicitly extracted", () => {
  assert.throws(() => validateProviderJsonText("{invalid"), /Invalid JSON/);
  const parsed = validateProviderJsonText(`\`\`\`json\n${validResponseText()}\n\`\`\``);
  assert.equal(parsed.assessment.provider, "nvidia");
});

test("successful network response returns validated metadata", async () => {
  const provider = createNvidiaRelevanceProvider(
    {
      NVIDIA_RELEVANCE_ENABLED: "true",
      NVIDIA_API_KEY: "secret",
      NVIDIA_RELEVANCE_MODEL: "model",
    },
    {
      fetch: async () =>
        response(completion(validResponseText()), 200, { "x-request-id": "request_1" }),
    }
  );
  const result = await provider.assess(input, { storeRawResponse: true });

  assert.equal(result.assessment.model, "model");
  assert.equal(result.requestMetadata.providerRequestId, "request_1");
  assert.equal(result.requestMetadata.tokenUsage?.totalTokens, 30);
  assert.ok(result.rawResponse);
});

test("OpenAI reference evaluator sends Responses API structured output request", async () => {
  let requestUrl = "";
  let requestBody: Record<string, unknown> = {};
  const provider = createOpenAIReferenceEvaluatorProvider(
    {
      OPENAI_REFERENCE_EVALUATOR_ENABLED: "true",
      OPENAI_API_KEY: "secret",
      OPENAI_REFERENCE_EVALUATOR_MODEL: "gpt-5.6-luna",
      OPENAI_REFERENCE_EVALUATOR_MAX_RETRIES: "0",
    },
    {
      fetch: async (url, init) => {
        requestUrl = url;
        requestBody = JSON.parse(init.body) as Record<string, unknown>;
        return response(
          responsesOutput(
            validResponseText({
              provider: "openai",
              model: "gpt-5.6-luna",
            })
          ),
          200,
          { "x-request-id": "request_openai_1" }
        );
      },
    }
  );

  const result = await provider.assess(input);

  assert.equal(requestUrl, "https://api.openai.com/v1/responses");
  assert.equal(requestBody.model, "gpt-5.6-luna");
  assert.equal(requestBody.store, false);
  assert.equal("temperature" in requestBody, false);
  assert.equal(
    (requestBody.text as { format?: { type?: string; strict?: boolean } }).format?.type,
    "json_schema"
  );
  assert.equal(
    (requestBody.text as { format?: { type?: string; strict?: boolean } }).format?.strict,
    true
  );
  assert.equal(result.assessment.provider, "openai");
  assert.equal(result.requestMetadata.providerRequestId, "request_openai_1");
  assert.equal(result.requestMetadata.tokenUsage?.totalTokens, 33);
  const requestInput = (requestBody.input as Array<{ content: Array<{ text: string }> }>)[1].content[0]
    .text;
  assert.equal(requestInput.includes("do-not-send"), false);
  assert.equal(requestInput.includes("nvidiaAssessment"), false);
  assert.equal(requestInput.includes("openaiAssessment"), false);
});

test("OpenAI reference evaluator rejects schema failures without retrying", async () => {
  let calls = 0;
  const provider = createOpenAIReferenceEvaluatorProvider(
    {
      OPENAI_REFERENCE_EVALUATOR_ENABLED: "true",
      OPENAI_API_KEY: "secret",
      OPENAI_REFERENCE_EVALUATOR_MODEL: "gpt-5.6-luna",
      OPENAI_REFERENCE_EVALUATOR_MAX_RETRIES: "2",
    },
    {
      fetch: async () => {
        calls += 1;
        return response(responsesOutput(validResponseText({ provider: "nvidia" })));
      },
    }
  );

  await assert.rejects(() => provider.assess(input), OpenAIReferenceSchemaValidationError);
  assert.equal(calls, 1);
});

test("OpenAI reference evaluator normalizes incomplete and refusal responses", async () => {
  const incompleteProvider = createOpenAIReferenceEvaluatorProvider(
    {
      OPENAI_REFERENCE_EVALUATOR_ENABLED: "true",
      OPENAI_API_KEY: "secret",
      OPENAI_REFERENCE_EVALUATOR_MODEL: "gpt-5.6-luna",
      OPENAI_REFERENCE_EVALUATOR_MAX_RETRIES: "0",
    },
    {
      fetch: async () => response(responsesOutput("{}", "incomplete")),
    }
  );

  await assert.rejects(() => incompleteProvider.assess(input), /incomplete/);

  const refusalProvider = createOpenAIReferenceEvaluatorProvider(
    {
      OPENAI_REFERENCE_EVALUATOR_ENABLED: "true",
      OPENAI_API_KEY: "secret",
      OPENAI_REFERENCE_EVALUATOR_MODEL: "gpt-5.6-luna",
      OPENAI_REFERENCE_EVALUATOR_MAX_RETRIES: "0",
    },
    {
      fetch: async () =>
        response({
          status: "completed",
          output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }],
        }),
    }
  );

  await assert.rejects(() => refusalProvider.assess(input), /refused/);
});

test("OpenAI authentication and model errors are distinct and never retried", async () => {
  let unauthorizedCalls = 0;
  const unauthorizedProvider = createOpenAIReferenceEvaluatorProvider(
    {
      OPENAI_REFERENCE_EVALUATOR_ENABLED: "true",
      OPENAI_API_KEY: "secret",
      OPENAI_REFERENCE_EVALUATOR_MODEL: "gpt-5.6-luna",
      OPENAI_REFERENCE_EVALUATOR_MAX_RETRIES: "2",
    },
    {
      fetch: async () => {
        unauthorizedCalls += 1;
        return response({ error: { code: "invalid_api_key" } }, 401);
      },
    }
  );

  await assert.rejects(() => unauthorizedProvider.assess(input), OpenAIReferenceAuthenticationError);
  assert.equal(unauthorizedCalls, 1);

  const unavailableProvider = createOpenAIReferenceEvaluatorProvider(
    {
      OPENAI_REFERENCE_EVALUATOR_ENABLED: "true",
      OPENAI_API_KEY: "secret",
      OPENAI_REFERENCE_EVALUATOR_MODEL: "gpt-5.6-luna",
      OPENAI_REFERENCE_EVALUATOR_MAX_RETRIES: "1",
    },
    {
      fetch: async () => response({ error: { code: "model_not_found" } }, 404),
    }
  );

  await assert.rejects(() => unavailableProvider.assess(input), OpenAIReferenceModelUnavailableError);
});

test("OpenAI HTTP 400 retains only allowlisted sanitized diagnostics", async () => {
  const provider = createOpenAIReferenceEvaluatorProvider(
    {
      OPENAI_REFERENCE_EVALUATOR_ENABLED: "true",
      OPENAI_API_KEY: "secret",
      OPENAI_REFERENCE_EVALUATOR_MODEL: "gpt-5.6-luna",
      OPENAI_REFERENCE_EVALUATOR_MAX_RETRIES: "0",
    },
    {
      fetch: async () =>
        response(
          {
            error: {
              type: "invalid_request_error",
              code: "unsupported_parameter",
              param: "temperature",
              message: "Unsupported parameter: temperature.",
              requestBody: "must-not-be-retained",
              authorization: "Bearer must-not-be-retained",
            },
            normalizedSignal: "must-not-be-retained",
            databaseUrl: "must-not-be-retained",
          },
          400,
          {
            "x-request-id": "request_openai_400",
            authorization: "Bearer must-not-be-retained",
            "x-extra": "must-not-be-retained",
          }
        ),
    }
  );

  await assert.rejects(
    () => provider.assess(input),
    (error: unknown) => {
      assert.ok(error instanceof OpenAIReferenceHttpError);
      assert.deepEqual(error.httpMetadata, {
        status: 400,
        error: {
          type: "invalid_request_error",
          code: "unsupported_parameter",
          param: "temperature",
          message: "Unsupported parameter: temperature.",
        },
        requestId: "request_openai_400",
      });
      assert.equal(JSON.stringify(error.httpMetadata).includes("must-not-be-retained"), false);
      return true;
    }
  );
});

test("OpenAI malformed, empty, and unexpected Responses output is rejected without retrying", async () => {
  for (const body of [
    { status: "completed", output: [] },
    { status: "completed", output: [{ type: "reasoning", content: [] }] },
    { status: "completed", output_text: validResponseText({ provider: "openai" }) },
  ]) {
    let calls = 0;
    const provider = createOpenAIReferenceEvaluatorProvider(
      {
        OPENAI_REFERENCE_EVALUATOR_ENABLED: "true",
        OPENAI_API_KEY: "secret",
        OPENAI_REFERENCE_EVALUATOR_MODEL: "gpt-5.6-luna",
        OPENAI_REFERENCE_EVALUATOR_MAX_RETRIES: "2",
      },
      {
        fetch: async () => {
          calls += 1;
          return response(body);
        },
      }
    );

    await assert.rejects(() => provider.assess(input), OpenAIReferenceInvalidResponseError);
    assert.equal(calls, 1);
  }
});

test("OpenAI retry count is bounded for transient responses", async () => {
  let calls = 0;
  const provider = createOpenAIReferenceEvaluatorProvider(
    {
      OPENAI_REFERENCE_EVALUATOR_ENABLED: "true",
      OPENAI_API_KEY: "secret",
      OPENAI_REFERENCE_EVALUATOR_MODEL: "gpt-5.6-luna",
      OPENAI_REFERENCE_EVALUATOR_MAX_RETRIES: "1",
    },
    {
      fetch: async () => {
        calls += 1;
        return calls === 1
          ? response({ error: { code: "server_error" } }, 500)
          : response(responsesOutput(validResponseText({ provider: "openai" })));
      },
    }
  );

  const result = await provider.assess(input);
  assert.equal(calls, 2);
  assert.equal(result.requestMetadata.retryCount, 1);
});

test("network retries 429 and 500 but not 401", async () => {
  let rateLimitCalls = 0;
  const rateLimitProvider = createNvidiaRelevanceProvider(
    {
      NVIDIA_RELEVANCE_ENABLED: "true",
      NVIDIA_API_KEY: "secret",
      NVIDIA_RELEVANCE_MODEL: "model",
    },
    {
      fetch: async () => {
        rateLimitCalls += 1;
        return rateLimitCalls === 1
          ? response({ error: "slow down" }, 429, { "retry-after": "0" })
          : response(completion(validResponseText()));
      },
    }
  );
  await rateLimitProvider.assess(input);
  assert.equal(rateLimitCalls, 2);

  let serverCalls = 0;
  const serverProvider = createNvidiaRelevanceProvider(
    {
      NVIDIA_RELEVANCE_ENABLED: "true",
      NVIDIA_API_KEY: "secret",
      NVIDIA_RELEVANCE_MODEL: "model",
    },
    {
      fetch: async () => {
        serverCalls += 1;
        return serverCalls === 1
          ? response({ error: "temporary" }, 500)
          : response(completion(validResponseText()));
      },
    }
  );
  await serverProvider.assess(input);
  assert.equal(serverCalls, 2);

  let unauthorizedCalls = 0;
  const unauthorizedProvider = createNvidiaRelevanceProvider(
    {
      NVIDIA_RELEVANCE_ENABLED: "true",
      NVIDIA_API_KEY: "secret",
      NVIDIA_RELEVANCE_MODEL: "model",
    },
    {
      fetch: async () => {
        unauthorizedCalls += 1;
        return response({ error: "no" }, 401);
      },
    }
  );
  await assert.rejects(() => unauthorizedProvider.assess(input, { maxRetries: 2 }));
  assert.equal(unauthorizedCalls, 1);
});

test("network timeout and retry exhaustion fail clearly", async () => {
  const provider = createNvidiaRelevanceProvider(
    {
      NVIDIA_RELEVANCE_ENABLED: "true",
      NVIDIA_API_KEY: "secret",
      NVIDIA_RELEVANCE_MODEL: "model",
    },
    {
      fetch: async (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    }
  );

  await assert.rejects(() => provider.assess(input, { timeoutMs: 5, maxRetries: 0 }), /timed out/);
});

test("malformed successful response is not retried", async () => {
  let calls = 0;
  const provider = createNvidiaRelevanceProvider(
    {
      NVIDIA_RELEVANCE_ENABLED: "true",
      NVIDIA_API_KEY: "secret",
      NVIDIA_RELEVANCE_MODEL: "model",
    },
    {
      fetch: async () => {
        calls += 1;
        return response(completion("{bad"));
      },
    }
  );

  await assert.rejects(() => provider.assess(input, { maxRetries: 2 }));
  assert.equal(calls, 1);
});

test("application owns final score and band", () => {
  const normalized = normalizeProviderAssessment(validProviderAssessment());
  const expected = Math.round(
    validDimensions.researchRelevance * DEFAULT_RELEVANCE_WEIGHTS.researchRelevance +
      validDimensions.novelty * DEFAULT_RELEVANCE_WEIGHTS.novelty +
      validDimensions.technologyImpact * DEFAULT_RELEVANCE_WEIGHTS.technologyImpact +
      validDimensions.portfolioUsefulness * DEFAULT_RELEVANCE_WEIGHTS.portfolioUsefulness +
      validDimensions.graduateValue * DEFAULT_RELEVANCE_WEIGHTS.graduateValue +
      validDimensions.communityAttention * DEFAULT_RELEVANCE_WEIGHTS.communityAttention
  );

  assert.equal(normalized.finalScore, expected);
  assert.equal(normalized.band, scoreToBand(expected));
});

test("custom validated weights work for final score", () => {
  const normalized = normalizeProviderAssessment(validProviderAssessment(), {
    weights: {
      researchRelevance: 0.5,
      novelty: 0.1,
      technologyImpact: 0.1,
      portfolioUsefulness: 0.1,
      graduateValue: 0.1,
      communityAttention: 0.1,
    },
  });

  assert.equal(normalized.finalScore, 64);
});

test("confidence normalization is bounded and deterministic", () => {
  const first = normalizeProviderAssessment(
    validProviderAssessment({
      technologies: [{ technology: "Unknown", confidence: 0.5, evidence: ["x"] }],
      warnings: ["missing metrics"],
    })
  );
  const second = normalizeProviderAssessment(
    validProviderAssessment({
      technologies: [{ technology: "Unknown", confidence: 0.5, evidence: ["x"] }],
      warnings: ["missing metrics"],
    })
  );
  const complete = normalizeProviderAssessment(validProviderAssessment());

  assert.ok(first.normalizedConfidence >= 0 && first.normalizedConfidence <= 1);
  assert.deepEqual(first.normalizedConfidence, second.normalizedConfidence);
  assert.ok(first.normalizedConfidence < complete.normalizedConfidence);
});

function mockClient(signalFound = true) {
  const creates: SignalRelevanceAssessmentCreateInput[] = [];
  const client: AssessmentPersistenceClient = {
    signal: {
      async findUnique() {
        if (!signalFound) return null;
        return {
          id: "sig_1",
          title: "Underwater archaeology NeRF dataset",
          summary: "Dataset with repository.",
          canonicalUrl: "https://example.com/signal",
          signalType: "DATASET",
          sourceName: "OpenHeritage3D",
          publishedAt: new Date("2026-06-01T00:00:00.000Z"),
          technologies: ["NeRF"],
          organizations: ["OpenHeritage3D"],
          researchers: ["Ada Researcher"],
          domains: ["marine archaeology"],
          keywords: ["dataset"],
          raw: { safe: true },
        };
      },
    },
    signalRelevanceAssessment: {
      async create(args) {
        creates.push(args.data);
        return {
          ...args.data,
          id: `assessment_${creates.length}`,
          createdAt: new Date("2026-07-01T00:00:00.000Z"),
        } satisfies StoredAssessmentRecord;
      },
    },
  };
  return { client, creates };
}

function mockProvider(result: ProviderRelevanceAssessment = validProviderAssessment()): RelevanceAssessmentProvider {
  return {
    provider: "nvidia",
    model: "model",
    version: "1.0.0",
    promptVersion: "1.0.0",
    async assess() {
      return {
        assessment: result,
        rawResponse: { redacted: true },
        requestMetadata: { durationMs: 5, retryCount: 0, providerRequestId: "request_1" },
      };
    },
  };
}

function mockOpenAIProvider(
  result: ProviderRelevanceAssessment = validProviderAssessment({
    provider: "openai",
    model: "gpt-5.6-luna",
  })
): RelevanceAssessmentProvider {
  return {
    provider: "openai",
    model: "gpt-5.6-luna",
    version: "1.0.0",
    promptVersion: "1.0.0",
    async assess() {
      return {
        assessment: result,
        rawResponse: null,
        requestMetadata: { durationMs: 7, retryCount: 0, tokenUsage: { totalTokens: 33 } },
      };
    },
  };
}

test("successful assessment is stored without overwriting previous assessments", async () => {
  const { client, creates } = mockClient();
  const first = await assessSignalWithNvidia("sig_1", {
    client,
    provider: mockProvider(),
    storeRawResponse: false,
  });
  const second = await assessSignalWithNvidia("sig_1", {
    client,
    provider: mockProvider(),
    storeRawResponse: false,
  });

  assert.equal(first.status, "success");
  assert.equal(second.status, "success");
  assert.equal(creates.length, 2);
  assert.equal(creates[0].rawResponseJson, null);
  assert.equal(creates[0].providerVersion, "1.0.0");
});

test("OpenAI reference assessment is stored append-only with OpenAI provider metadata", async () => {
  const { client, creates } = mockClient();
  const result = await assessSignalWithOpenAIReference("sig_1", {
    client,
    provider: mockOpenAIProvider(),
  });

  assert.equal(result.status, "success");
  assert.equal(result.provider, "openai");
  assert.equal(creates.length, 1);
  assert.equal(creates[0].provider, "openai");
  assert.equal(creates[0].model, "gpt-5.6-luna");
  assert.equal(creates[0].rawResponseJson, null);
});

test("failure assessment is stored and unknown Signal ID fails", async () => {
  const { client, creates } = mockClient();
  const provider: RelevanceAssessmentProvider = {
    provider: "nvidia",
    model: "model",
    version: "1.0.0",
    async assess() {
      throw new NvidiaSchemaValidationError(["bad"]);
    },
  };

  await assert.rejects(() => assessSignalWithNvidia("sig_1", { client, provider }));
  assert.equal(creates.length, 1);
  assert.equal(creates[0].status, "failed");
  assert.equal(creates[0].errorCode, "schema_validation_error");

  await assert.rejects(() =>
    assessSignalWithNvidia("missing", { client: mockClient(false).client, provider })
  );
});

test("OpenAI failures persist an append-only failed row without altering NVIDIA rows", async () => {
  const { client, creates } = mockClient();
  const provider: RelevanceAssessmentProvider = {
    provider: "openai",
    model: "gpt-5.6-luna",
    version: "1.0.0",
    promptVersion: "1.0.0",
    async assess() {
      throw new OpenAIReferenceAuthenticationError();
    },
  };

  await assert.rejects(() => assessSignalWithOpenAIReference("sig_1", { client, provider }));
  assert.equal(creates.length, 1);
  assert.equal(creates[0].provider, "openai");
  assert.equal(creates[0].status, "failed");
  assert.equal(creates[0].errorCode, "authentication_error");
});

test("provider identity mismatches cannot persist cross-provider successes", async () => {
  const { client, creates } = mockClient();
  const mismatchedProvider = mockProvider(
    validProviderAssessment({ provider: "openai", model: "gpt-5.6-luna" })
  );

  await assert.rejects(
    () => assessSignalWithNvidia("sig_1", { client, provider: mismatchedProvider }),
    RelevanceProviderIdentityError
  );
  assert.equal(creates.length, 1);
  assert.equal(creates[0].provider, "nvidia");
  assert.equal(creates[0].status, "failed");

  const { client: secondClient, creates: secondCreates } = mockClient();
  await assert.rejects(
    () => assessSignalWithNvidia("sig_1", { client: secondClient, provider: mockOpenAIProvider() }),
    RelevanceProviderIdentityError
  );
  assert.equal(secondCreates.length, 0);
});

test("comparison service returns deterministic, NVIDIA, and OpenAI score deltas", async () => {
  const signal = {
    id: "sig_1",
    title: "Underwater archaeology NeRF dataset",
    summary: "Dataset with repository.",
    canonicalUrl: "https://example.com/signal",
    signalType: "DATASET",
    sourceName: "OpenHeritage3D",
    publishedAt: new Date("2026-06-01T00:00:00.000Z"),
    technologies: ["NeRF"],
    organizations: ["OpenHeritage3D"],
    researchers: ["Ada Researcher"],
    domains: ["marine archaeology"],
    keywords: ["dataset"],
    raw: { safe: true },
  };
  const records = [
    {
      id: "assessment_openai",
      signalId: "sig_1",
      assessmentType: "ai",
      provider: "openai",
      model: "gpt-5.6-luna",
      providerVersion: "1.0.0",
      promptVersion: "1.0.0",
      scoringVersion: "1.0.0",
      dimensionsJson: validDimensions,
      domainsJson: ["marineArchaeology"],
      technologiesJson: ["NeRF"],
      explanation: "reference",
      providerConfidence: 0.8,
      normalizedConfidence: 0.7,
      finalScore: 65,
      band: "MEDIUM",
      rawResponseJson: null,
      requestMetadataJson: null,
      status: "success",
      errorCode: null,
      errorMessage: null,
      createdAt: new Date("2026-07-02T00:00:00.000Z"),
    },
    {
      id: "assessment_nvidia",
      signalId: "sig_1",
      assessmentType: "ai",
      provider: "nvidia",
      model: "nvidia-model",
      providerVersion: "1.0.0",
      promptVersion: "1.0.0",
      scoringVersion: "1.0.0",
      dimensionsJson: validDimensions,
      domainsJson: ["marineArchaeology"],
      technologiesJson: ["NeRF"],
      explanation: "nvidia",
      providerConfidence: 0.9,
      normalizedConfidence: 0.6,
      finalScore: 60,
      band: "MEDIUM",
      rawResponseJson: null,
      requestMetadataJson: null,
      status: "success",
      errorCode: null,
      errorMessage: null,
      createdAt: new Date("2026-07-01T00:00:00.000Z"),
    },
  ];
  const client = {
    signal: {
      async findUnique() {
        return signal;
      },
      async findMany() {
        return [];
      },
    },
    signalRelevanceAssessment: {
      async create() {
        throw new Error("not used");
      },
      async findMany() {
        return records;
      },
    },
  };

  const comparison = await getSignalRelevanceComparison("sig_1", client as never);

  assert.equal(comparison.nvidia?.finalScore, 60);
  assert.equal(comparison.openai?.finalScore, 65);
  assert.equal(comparison.deltas.openaiVsNvidia, 5);
  assert.equal(
    comparison.deltas.nvidiaVsDeterministic,
    60 - comparison.deterministic.finalScore
  );
  assert.equal(comparison.human, null);
  assert.equal(comparison.taxonomyAgreement.openaiVsNvidia, "full");
});

test("OpenAI reference candidate selector uses latest low-confidence NVIDIA assessment and caps limit", async () => {
  const rows = [
    {
      id: "sig_low",
      title: "Low confidence signal",
      summary: null,
      canonicalUrl: "https://example.com/low",
      signalType: "PAPER",
      sourceName: null,
      publishedAt: null,
      technologies: [],
      organizations: [],
      researchers: [],
      domains: [],
      keywords: [],
      raw: null,
      relevanceAssessments: [
        {
          id: "assessment_low",
          signalId: "sig_low",
          provider: "nvidia",
          model: "model",
          providerVersion: "1.0.0",
          promptVersion: "1.0.0",
          scoringVersion: "1.0.0",
          dimensionsJson: validDimensions,
          domainsJson: [],
          technologiesJson: [],
          explanation: null,
          providerConfidence: 0.5,
          normalizedConfidence: 0.4,
          finalScore: 40,
          band: "LOW",
          status: "success",
          errorCode: null,
          errorMessage: null,
          createdAt: new Date(),
        },
      ],
    },
    {
      id: "sig_high",
      title: "High confidence signal",
      summary: null,
      canonicalUrl: "https://example.com/high",
      signalType: "PAPER",
      sourceName: null,
      publishedAt: null,
      technologies: [],
      organizations: [],
      researchers: [],
      domains: [],
      keywords: [],
      raw: null,
      relevanceAssessments: [
        {
          id: "assessment_high",
          signalId: "sig_high",
          provider: "nvidia",
          model: "model",
          providerVersion: "1.0.0",
          promptVersion: "1.0.0",
          scoringVersion: "1.0.0",
          dimensionsJson: validDimensions,
          domainsJson: [],
          technologiesJson: [],
          explanation: null,
          providerConfidence: 0.9,
          normalizedConfidence: 0.9,
          finalScore: 90,
          band: "HIGH",
          status: "success",
          errorCode: null,
          errorMessage: null,
          createdAt: new Date(),
        },
      ],
    },
  ];
  const client = {
    signal: {
      async findUnique() {
        return null;
      },
      async findMany(args: { take: number; orderBy: unknown }) {
        assert.equal(args.take, 50);
        assert.deepEqual(args.orderBy, [{ updatedAt: "desc" }, { id: "asc" }]);
        return rows;
      },
    },
    signalRelevanceAssessment: {
      async create() {
        throw new Error("not used");
      },
      async findMany() {
        return [];
      },
    },
  };

  const candidates = await selectOpenAIReferenceCandidates({
    limit: 50,
    confidenceThreshold: 0.65,
    client: client as never,
  });

  assert.deepEqual(candidates, [
    {
      signalId: "sig_low",
      title: "Low confidence signal",
      nvidiaAssessmentId: "assessment_low",
      nvidiaNormalizedConfidence: 0.4,
    },
  ]);
});

test("candidate selection only uses the latest successful NVIDIA assessment", async () => {
  const rows = [
    {
      id: "sig_latest_high",
      title: "Latest NVIDIA is high confidence",
      relevanceAssessments: [
        {
          id: "nvidia_latest_high",
          signalId: "sig_latest_high",
          provider: "nvidia",
          normalizedConfidence: 0.9,
        },
      ],
    },
    {
      id: "sig_latest_low",
      title: "Latest NVIDIA is low confidence",
      relevanceAssessments: [
        {
          id: "nvidia_latest_low",
          signalId: "sig_latest_low",
          provider: "nvidia",
          normalizedConfidence: 0.3,
        },
      ],
    },
  ];
  let providerCalls = 0;
  const client = {
    signal: {
      async findUnique() {
        return null;
      },
      async findMany() {
        return rows;
      },
    },
    signalRelevanceAssessment: {
      async create() {
        providerCalls += 1;
        throw new Error("not used");
      },
      async findMany() {
        providerCalls += 1;
        throw new Error("not used");
      },
    },
  };

  const candidates = await selectOpenAIReferenceCandidates({
    limit: 2,
    confidenceThreshold: 0.65,
    client: client as never,
  });

  assert.deepEqual(candidates.map((candidate) => candidate.signalId), ["sig_latest_low"]);
  assert.equal(providerCalls, 0);
  await assert.rejects(
    () => selectOpenAIReferenceCandidates({ limit: Number.NaN, client: client as never }),
    /positive integer/
  );
});

test("taxonomy agreement distinguishes full, partial, none, unavailable, and empty sets", () => {
  const marine = { domains: ["marineArchaeology"], technologies: ["NeRF"] };
  assert.equal(taxonomyAgreementFor(marine, marine), "full");
  assert.equal(
    taxonomyAgreementFor(marine, { domains: ["marineArchaeology"], technologies: ["sonar"] }),
    "partial"
  );
  assert.equal(
    taxonomyAgreementFor(marine, { domains: ["conservation"], technologies: ["sonar"] }),
    "none"
  );
  assert.equal(taxonomyAgreementFor(marine, null), "unavailable");
  assert.equal(taxonomyAgreementFor({ domains: [], technologies: [] }, { domains: [], technologies: [] }), "full");
});

async function run() {
  for (const { name, fn } of tests) {
    await fn();
    console.log(`ok - ${name}`);
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
