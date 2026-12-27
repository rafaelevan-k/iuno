import { createHash } from "node:crypto";

import { IdempotencyKeySchema, PROBLEM_CODES } from "@iuno/contracts";
import type { IdempotencyRepository, StoredResponse } from "@iuno/db";
import { reportError } from "@iuno/telemetry/node";
import type { Request, RequestHandler, Response } from "express";

import { canonicalJson } from "../canonical-json.js";
import { ApiError } from "./errors.js";
import { traceIdOf } from "./tracing.js";
import { getUserServices } from "./user-services.js";

export type IdempotencyStore = Pick<
  IdempotencyRepository,
  "claim" | "complete" | "release"
>;

export type MutationContext = {
  /** Identifies the request in the audit trail; equals `X-Request-Id`. */
  traceId: string;
  idempotencyKey: string;
  ifMatch?: string;
};

type MutationResult = {
  status: number;
  headers?: Record<string, string>;
  body?: unknown;
  /** The change itself had already been applied by an earlier request. */
  replayed?: boolean;
};

function readKey(request: Request): string {
  const result = IdempotencyKeySchema.safeParse(request.get("Idempotency-Key"));
  if (result.success) return result.data;
  throw new ApiError(PROBLEM_CODES.validationError, undefined, [{
    path: ["headers", "idempotency-key"],
    code: "custom",
    message: "Send a UUID that is unique to this change",
  }]);
}

/** Tells whether the same key comes with another request. */
function hashOf(body: unknown): string {
  let text: string;
  try {
    text = canonicalJson(body);
  } catch (error) {
    // Nothing that Iuno takes is nested so deeply that the stack is not enough.
    if (error instanceof RangeError) throw new ApiError(PROBLEM_CODES.validationError, "The request body is nested too deeply.");
    throw error;
  }
  return createHash("sha256").update(text).digest("hex");
}

function send(response: Response, result: StoredResponse, replayed: boolean) {
  response
    .status(result.status)
    .set(result.headers)
    .set("Cache-Control", "no-store")
    .set("Idempotency-Replayed", String(replayed));
  if (result.body === undefined) response.end();
  else response.json(result.body);
}

/**
 * Wraps a mutation so that repeating it with the same `Idempotency-Key` returns
 * the first successful response. Failures are not stored: they change nothing,
 * and a retry may succeed. Place it after `validateRequest`.
 */
export function idempotentMutation(
  mutate: (
    request: Request,
    response: Response,
    context: MutationContext,
  ) => Promise<MutationResult>,
): RequestHandler {
  return async (request, response) => {
    const store = getUserServices(response).idempotencyStore;
    const key = readKey(request);
    const claim = await store.claim({
      key,
      method: request.method,
      route: request.baseUrl + request.path,
      payloadHash: hashOf(request.body),
    });

    if (claim.state === "completed") {
      send(response, claim.response, true);
      return;
    }
    if (claim.state === "mismatch") {
      throw new ApiError(
        PROBLEM_CODES.idempotencyConflict,
        "Idempotency key sudah digunakan untuk permintaan yang berbeda.",
      );
    }
    if (claim.state === "in_progress") {
      response.set("Retry-After", "1");
      throw new ApiError(
        PROBLEM_CODES.idempotencyInProgress,
        "Permintaan yang sama masih diproses. Coba lagi sebentar.",
      );
    }

    const ifMatch = request.get("If-Match");
    let result: MutationResult;
    try {
      result = await mutate(request, response, {
        traceId: traceIdOf(response),
        idempotencyKey: key,
        ...(ifMatch === undefined ? {} : { ifMatch }),
      });
    } catch (error) {
      // An unreleased claim expires by itself, so report the original error.
      await store.release(claim.claimId).catch(() => undefined);
      throw error;
    }

    const stored = {
      status: result.status,
      headers: result.headers ?? {},
      body: result.body,
    };
    try {
      await store.complete(claim.claimId, stored);
    } catch (error) {
      // The change is committed; failing now would wrongly report otherwise.
      reportError("answer_not_kept", error);
    }
    send(response, stored, result.replayed ?? false);
  };
}
