import type { ApiConfig } from "@iuno/config";
import { PROBLEM_CODES } from "@iuno/contracts";
import { log } from "@iuno/telemetry/node";
import type { RequestHandler } from "express";
import { ipKeyGenerator, rateLimit, type Store } from "express-rate-limit";

import { ApiError } from "./errors.js";
import { findSignedInUser, isSafeMethod } from "./session.js";

export type RateLimitClass = keyof ApiConfig["rateLimits"];

/** Counts are kept in process memory without it. */
export type CreateRateLimitStore = (name: RateLimitClass) => Store;

/** A POST that only calculates and stores nothing. Trying out plans must not use up what is left for saving. */
const CALCULATION = /^\/goals\/[^/]+\/projection$/;

/** The library would print the error itself. */
const tell = (...given: unknown[]) => log("rate_limit_not_counted", {}, given.find((part) => part instanceof Error));

export type RateLimits = ReturnType<typeof createRateLimits>;

/** Counts per user once signed in, and per address before that. */
export function createRateLimits(
  config: Pick<ApiConfig, "rateLimits" | "rateLimitWindowMs">,
  createStore?: CreateRateLimitStore,
) {
  const limit = (name: RateLimitClass, { allowWithoutStore }: { allowWithoutStore: boolean }) =>
    rateLimit({
      identifier: name,
      windowMs: config.rateLimitWindowMs,
      limit: config.rateLimits[name],
      standardHeaders: "draft-8",
      legacyHeaders: false,
      keyGenerator: (request, response) => {
        const user = findSignedInUser(response);
        return user === undefined ? `ip:${ipKeyGenerator(request.ip ?? "")}` : `user:${user.id}`;
      },
      handler: (_request, _response, next) => {
        next(new ApiError(PROBLEM_CODES.rateLimitExceeded));
      },
      passOnStoreError: allowWithoutStore,
      logger: { warn: tell, error: tell },
      ...(createStore === undefined ? {} : { store: createStore(name) }),
    });

  // When the shared store is down the owner keeps access to their data, but
  // guessing passwords and spending money on AI must never become unlimited.
  const read = limit("read", { allowWithoutStore: true });
  const mutation = limit("mutation", { allowWithoutStore: true });
  const auth = limit("auth", { allowWithoutStore: false });
  const ai = limit("ai", { allowWithoutStore: false });

  const readOr = (change: RequestHandler): RequestHandler => (request, response, next) =>
    (isSafeMethod(request.method) || CALCULATION.test(request.path) ? read : change)(request, response, next);

  return {
    read,
    /** For requests to the user's own data. */
    data: readOr(mutation),
    /** For sign-in: checking the session is a read, everything else is strict. */
    signIn: readOr(auth),
    /** Add to each route that calls a model, on top of `data`. */
    ai,
  };
}
