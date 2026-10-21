/**
 * Typed application error (Tech_0.5.2). It carries a stable machine code, an HTTP
 * status and a message that is safe to show to people. Anything that is not an
 * AppError becomes a generic 500 and its details go to the logs only.
 */
export const ERROR_STATUS = {
  validation_failed: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  idempotency_mismatch: 422,
  rule_violation: 422,
  rate_limited: 429,
  unavailable: 503,
  internal: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export type FieldErrors = Record<string, string[]>;

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly fields?: FieldErrors;
  readonly details?: Record<string, unknown>;

  constructor(
    code: ErrorCode,
    publicMessage: string,
    options: { fields?: FieldErrors; details?: Record<string, unknown>; cause?: unknown } = {},
  ) {
    super(publicMessage, { cause: options.cause });
    this.name = "AppError";
    this.code = code;
    this.status = ERROR_STATUS[code];
    this.fields = options.fields;
    this.details = options.details;
  }

  static notFound(message = "We could not find that.") {
    return new AppError("not_found", message);
  }
  static forbidden(message = "You do not have access to do that.") {
    return new AppError("forbidden", message);
  }
  static unauthenticated(message = "Sign in to continue.") {
    return new AppError("unauthenticated", message);
  }
  static conflict(message: string, details?: Record<string, unknown>) {
    return new AppError("conflict", message, { details });
  }
  static rule(message: string, details?: Record<string, unknown>) {
    return new AppError("rule_violation", message, { details });
  }
  static validation(message: string, fields?: FieldErrors) {
    return new AppError("validation_failed", message, { fields });
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export type ErrorBody = {
  error: {
    code: ErrorCode;
    message: string;
    fields?: FieldErrors;
    details?: Record<string, unknown>;
  };
};

/** Maps any thrown value to a status and a body that is safe to send to a client. */
export function toErrorResponse(error: unknown): { status: number; body: ErrorBody } {
  if (isAppError(error)) {
    return {
      status: error.status,
      body: {
        error: {
          code: error.code,
          message: error.message,
          ...(error.fields ? { fields: error.fields } : {}),
          ...(error.details ? { details: error.details } : {}),
        },
      },
    };
  }
  return {
    status: 500,
    body: { error: { code: "internal", message: "Something went wrong on our side. Try again." } },
  };
}
