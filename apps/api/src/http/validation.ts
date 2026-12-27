import {
  PROBLEM_CODES,
  type ValidationIssue,
} from "@iuno/contracts";
import type { RequestHandler, Response } from "express";
import type { ZodType } from "zod";

import { ApiError } from "./errors.js";

export type RequestContract = {
  params?: ZodType;
  query?: ZodType;
  body?: ZodType;
};

type RequestPart = keyof RequestContract;
type ValidatedRequest = Partial<Record<RequestPart, unknown>>;

const requestParts = ["params", "query", "body"] as const;

/** PostgreSQL cannot store the character with the number 0 or half of a pair, and nobody can type either. */
function hasBrokenText(value: unknown): boolean {
  // Not recursive, because a body can be nested deeper than the stack.
  const waiting = [value];
  while (waiting.length > 0) {
    const next = waiting.pop();
    if (typeof next === "string" && (next.includes("\0") || /\p{Surrogate}/u.test(next))) return true;
    if (typeof next === "object" && next !== null) for (const part of Object.values(next)) waiting.push(part);
  }
  return false;
}

export function validateRequest(contract: RequestContract): RequestHandler {
  return (request, response, next) => {
    const validated: ValidatedRequest = {};
    const issues: ValidationIssue[] = [];

    for (const part of requestParts) {
      const schema = contract[part];

      if (schema === undefined) {
        continue;
      }

      if (hasBrokenText(request[part])) {
        issues.push({ path: [part], code: "custom", message: "A text has a character that does not exist" });
        continue;
      }

      const result = schema.safeParse(request[part]);

      if (result.success) {
        validated[part] = result.data;
        continue;
      }

      issues.push(
        ...result.error.issues.map((issue) => ({
          path: [part, ...issue.path.map((segment) => String(segment))],
          code: issue.code,
          message: issue.message,
        })),
      );
    }

    if (issues.length > 0) {
      next(new ApiError(PROBLEM_CODES.validationError, undefined, issues));
      return;
    }

    response.locals.validatedRequest = validated;
    next();
  };
}

export function getValidatedRequest<Result>(response: Response): Result {
  const validatedRequest: unknown = response.locals.validatedRequest;

  if (validatedRequest === undefined) {
    throw new ApiError(
      PROBLEM_CODES.internalServerError,
      "Validated request data is unavailable.",
    );
  }

  return validatedRequest as Result;
}
