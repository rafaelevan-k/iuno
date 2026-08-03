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

export function validateRequest(contract: RequestContract): RequestHandler {
  return (request, response, next) => {
    const validated: ValidatedRequest = {};
    const issues: ValidationIssue[] = [];

    for (const part of requestParts) {
      const schema = contract[part];

      if (schema === undefined) {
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
