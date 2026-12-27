import {
  PROBLEM_CODES,
  type ProblemCode,
  type ProblemDetails,
  type ValidationIssue,
} from "@iuno/contracts";
import { isDatabaseUnavailable } from "@iuno/db";
import { reportError } from "@iuno/telemetry/node";
import type { ErrorRequestHandler, RequestHandler } from "express";

import { noteFailure } from "./tracing.js";

type ProblemDefinition = {
  status: number;
  title: string;
  defaultDetail: string;
};

const problemDefinitions = {
  [PROBLEM_CODES.routeNotFound]: {
    status: 404,
    title: "Route not found",
    defaultDetail: "The requested API route does not exist.",
  },
  [PROBLEM_CODES.malformedJson]: {
    status: 400,
    title: "Malformed JSON",
    defaultDetail: "The request body contains malformed JSON.",
  },
  [PROBLEM_CODES.payloadTooLarge]: {
    status: 413,
    title: "Payload too large",
    defaultDetail: "The request body is larger than this route accepts.",
  },
  [PROBLEM_CODES.validationError]: {
    status: 400,
    title: "Request validation failed",
    defaultDetail: "One or more request fields are invalid.",
  },
  [PROBLEM_CODES.invalidCursor]: {
    status: 400,
    title: "Invalid pagination cursor",
    defaultDetail: "The pagination cursor is invalid or no longer supported.",
  },
  [PROBLEM_CODES.corsOriginDenied]: {
    status: 403,
    title: "Origin not allowed",
    defaultDetail: "The request origin is not allowed to access this API.",
  },
  [PROBLEM_CODES.authenticationRequired]: {
    status: 401,
    title: "Authentication required",
    defaultDetail: "Sign in to use this resource.",
  },
  [PROBLEM_CODES.reauthenticationRequired]: {
    status: 403,
    title: "Recent sign-in required",
    defaultDetail: "Sign in again to confirm this action.",
  },
  [PROBLEM_CODES.consentRequired]: {
    status: 403,
    title: "Consent required",
    defaultDetail: "This action needs a consent that is not in force.",
  },
  [PROBLEM_CODES.rateLimitExceeded]: {
    status: 429,
    title: "Rate limit exceeded",
    defaultDetail: "Too many requests were sent in the current time window.",
  },
  [PROBLEM_CODES.resourceNotFound]: {
    status: 404,
    title: "Resource not found",
    defaultDetail: "The requested resource does not exist.",
  },
  [PROBLEM_CODES.idempotencyConflict]: {
    status: 409,
    title: "Idempotency conflict",
    defaultDetail: "The idempotency key was already used for a different request.",
  },
  [PROBLEM_CODES.idempotencyInProgress]: {
    status: 409,
    title: "Request still in progress",
    defaultDetail: "The first request with this idempotency key is still running. Retry shortly.",
  },
  [PROBLEM_CODES.preconditionFailed]: {
    status: 412,
    title: "Precondition failed",
    defaultDetail: "The resource changed since the version in If-Match.",
  },
  [PROBLEM_CODES.confirmationRequired]: {
    status: 409,
    title: "Confirmation required",
    defaultDetail: "Check the reported warnings and confirm them to continue.",
  },
  [PROBLEM_CODES.portfolioConflict]: {
    status: 409,
    title: "Portfolio conflict",
    defaultDetail: "The portfolio change conflicts with the current ledger.",
  },
  [PROBLEM_CODES.profileIncomplete]: {
    status: 409,
    title: "Profile incomplete",
    defaultDetail: "Part of the profile is missing or outdated.",
  },
  [PROBLEM_CODES.jobConflict]: {
    status: 409,
    title: "Job conflict",
    defaultDetail: "The state of the job does not allow this.",
  },
  [PROBLEM_CODES.reviewConflict]: {
    status: 409,
    title: "Review conflict",
    defaultDetail: "The review is completed.",
  },
  [PROBLEM_CODES.signalConflict]: {
    status: 409,
    title: "Signal conflict",
    defaultDetail: "A newer signal of the same kind counts already.",
  },
  [PROBLEM_CODES.journalUnavailable]: {
    status: 503,
    title: "Journal unavailable",
    defaultDetail: "The key that the journal is encrypted with is not on this server.",
  },
  [PROBLEM_CODES.assistantUnavailable]: {
    status: 503,
    title: "Assistant unavailable",
    defaultDetail: "Conversations cannot be stored or answered on this server.",
  },
  [PROBLEM_CODES.serviceUnavailable]: {
    status: 503,
    title: "Service unavailable",
    defaultDetail: "The portfolio service is not configured for this process.",
  },
  [PROBLEM_CODES.internalServerError]: {
    status: 500,
    title: "Internal server error",
    defaultDetail: "The API could not complete the request.",
  },
} as const satisfies Record<ProblemCode, ProblemDefinition>;

export class ApiError extends Error {
  readonly code: ProblemCode;
  readonly issues: ValidationIssue[] | undefined;
  /** Sent as `Retry-After`. */
  readonly retryAfterSeconds: number | undefined;

  constructor(
    code: ProblemCode,
    detail?: string,
    issues?: ValidationIssue[],
    { retryAfterSeconds }: { retryAfterSeconds?: number } = {},
  ) {
    super(detail ?? problemDefinitions[code].defaultDetail);
    this.name = "ApiError";
    this.code = code;
    this.issues = issues;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function isMalformedJsonError(error: unknown): boolean {
  return (
    error instanceof SyntaxError &&
    "type" in error &&
    error.type === "entity.parse.failed"
  );
}

const isTooLargeError = (error: unknown): boolean =>
  error instanceof Error && "type" in error && error.type === "entity.too.large";

/** Any complaint about the body by whoever reads it, such as an encoding that it does not know. */
const isUnreadableError = (error: unknown): boolean =>
  error instanceof Error && "type" in error && "status" in error && typeof error.status === "number" && error.status < 500;

/** Whether it was thrown to be answered like this, by us or by whoever reads a body. */
const isKnown = (error: unknown): boolean => error instanceof ApiError || isUnreadableError(error);

/** The client closed the connection before it had everything. */
const hasLeft = (error: unknown): boolean => error instanceof Error && "code" in error && error.code === "ERR_STREAM_PREMATURE_CLOSE";

function getApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }

  if (isMalformedJsonError(error)) {
    return new ApiError(PROBLEM_CODES.malformedJson);
  }

  if (isTooLargeError(error)) {
    return new ApiError(PROBLEM_CODES.payloadTooLarge);
  }

  if (isUnreadableError(error)) {
    return new ApiError(PROBLEM_CODES.validationError, "The request body cannot be read. Send UTF-8 without compression.");
  }

  // The web then shows the last answer that it kept, with its age, and holds on to what was to be saved.
  if (isDatabaseUnavailable(error)) {
    return new ApiError(PROBLEM_CODES.serviceUnavailable, "The database does not answer right now. Send the same request again in a moment.", undefined, { retryAfterSeconds: 5 });
  }

  return new ApiError(PROBLEM_CODES.internalServerError);
}

export const notFoundHandler: RequestHandler = (request, _response, next) => {
  next(
    new ApiError(
      PROBLEM_CODES.routeNotFound,
      `No route matches ${request.method} ${request.path}.`,
    ),
  );
};

export const errorHandler: ErrorRequestHandler = (
  error,
  request,
  response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Express knows an error handler by its four parameters.
  _next,
) => {
  if (response.headersSent) {
    // Express would print the error whole. The broken connection tells the client that something is missing.
    if (!hasLeft(error)) reportError("stream_cut_short", error);
    response.destroy();
    return;
  }

  const apiError = getApiError(error);
  noteFailure(response, { errorCode: apiError.code, ...(!isKnown(error) && { error }) });
  const definition = problemDefinitions[apiError.code];
  const problem: ProblemDetails = {
    type: `urn:iuno:problem:${apiError.code.toLowerCase()}`,
    title: definition.title,
    status: definition.status,
    detail: apiError.message,
    instance: request.path,
    code: apiError.code,
    ...(apiError.issues === undefined ? {} : { errors: apiError.issues }),
  };

  if (apiError.retryAfterSeconds !== undefined) response.set("Retry-After", String(apiError.retryAfterSeconds));
  response
    .status(definition.status)
    .type("application/problem+json")
    .set("Cache-Control", "no-store")
    .json(problem);
};
