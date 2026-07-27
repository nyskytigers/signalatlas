export class NvidiaProviderError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, retryable = false) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.retryable = retryable;
  }
}

export class NvidiaConfigurationError extends NvidiaProviderError {
  constructor(message: string) {
    super("configuration_error", message, false);
  }
}

export class NvidiaProviderDisabledError extends NvidiaProviderError {
  constructor() {
    super("provider_disabled", "NVIDIA relevance provider is disabled.", false);
  }
}

export class NvidiaTimeoutError extends NvidiaProviderError {
  constructor(message = "NVIDIA relevance request timed out.") {
    super("timeout", message, true);
  }
}

export class NvidiaRateLimitError extends NvidiaProviderError {
  readonly retryAfterMs: number | null;

  constructor(message = "NVIDIA relevance request was rate limited.", retryAfterMs: number | null = null) {
    super("rate_limited", message, true);
    this.retryAfterMs = retryAfterMs;
  }
}

export class NvidiaHttpError extends NvidiaProviderError {
  readonly status: number;

  constructor(status: number, message: string, retryable: boolean) {
    super("http_error", message, retryable);
    this.status = status;
  }
}

export class NvidiaInvalidResponseError extends NvidiaProviderError {
  constructor(message: string) {
    super("invalid_response", message, false);
  }
}

export class NvidiaSchemaValidationError extends NvidiaProviderError {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super("schema_validation_error", `NVIDIA response failed schema validation: ${issues.join("; ")}`, false);
    this.issues = [...issues];
  }
}

export type OpenAIReferenceHttpErrorMetadata = {
  status: number;
  error: {
    type: string | null;
    code: string | null;
    param: string | null;
    message: string | null;
  };
  requestId: string | null;
};

export class OpenAIReferenceEvaluatorError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly httpMetadata: OpenAIReferenceHttpErrorMetadata | null;

  constructor(
    code: string,
    message: string,
    retryable = false,
    httpMetadata: OpenAIReferenceHttpErrorMetadata | null = null
  ) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.retryable = retryable;
    this.httpMetadata = httpMetadata;
  }
}

export class RelevanceProviderIdentityError extends Error {
  readonly code = "provider_identity_mismatch";

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class OpenAIReferenceConfigurationError extends OpenAIReferenceEvaluatorError {
  constructor(message: string) {
    super("configuration_error", message, false);
  }
}

export class OpenAIReferenceDisabledError extends OpenAIReferenceEvaluatorError {
  constructor() {
    super("provider_disabled", "OpenAI reference evaluator is disabled.", false);
  }
}

export class OpenAIReferenceAuthenticationError extends OpenAIReferenceEvaluatorError {
  constructor(httpMetadata: OpenAIReferenceHttpErrorMetadata | null = null) {
    super(
      "authentication_error",
      "OpenAI reference evaluator authentication failed.",
      false,
      httpMetadata
    );
  }
}

export class OpenAIReferenceAuthorizationError extends OpenAIReferenceEvaluatorError {
  constructor(httpMetadata: OpenAIReferenceHttpErrorMetadata | null = null) {
    super(
      "authorization_error",
      "OpenAI reference evaluator is not authorized for this request.",
      false,
      httpMetadata
    );
  }
}

export class OpenAIReferenceModelUnavailableError extends OpenAIReferenceEvaluatorError {
  constructor(httpMetadata: OpenAIReferenceHttpErrorMetadata | null = null) {
    super(
      "model_unavailable",
      "Configured OpenAI reference evaluator model is unavailable.",
      false,
      httpMetadata
    );
  }
}

export class OpenAIReferenceTimeoutError extends OpenAIReferenceEvaluatorError {
  constructor(message = "OpenAI reference evaluator request timed out.") {
    super("timeout", message, true);
  }
}

export class OpenAIReferenceRateLimitError extends OpenAIReferenceEvaluatorError {
  readonly retryAfterMs: number | null;

  constructor(
    message = "OpenAI reference evaluator request was rate limited.",
    retryAfterMs: number | null = null,
    httpMetadata: OpenAIReferenceHttpErrorMetadata | null = null
  ) {
    super("rate_limited", message, true, httpMetadata);
    this.retryAfterMs = retryAfterMs;
  }
}

export class OpenAIReferenceHttpError extends OpenAIReferenceEvaluatorError {
  readonly status: number;

  constructor(
    httpMetadata: OpenAIReferenceHttpErrorMetadata,
    message: string,
    retryable: boolean
  ) {
    super("http_error", message, retryable, httpMetadata);
    this.status = httpMetadata.status;
  }
}

export class OpenAIReferenceInvalidResponseError extends OpenAIReferenceEvaluatorError {
  constructor(message: string) {
    super("invalid_response", message, false);
  }
}

export class OpenAIReferenceSchemaValidationError extends OpenAIReferenceEvaluatorError {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super("schema_validation_error", `OpenAI response failed schema validation: ${issues.join("; ")}`, false);
    this.issues = [...issues];
  }
}
