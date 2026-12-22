import {
  createOpenApiDocument,
  PROBLEM_CODES,
  type ApiMetadata,
  type HealthResponse,
  type ReadinessResponse,
} from "@iuno/contracts";
import { Router } from "express";

import { ApiError } from "../../http/errors.js";
import type { IdempotencyStore } from "../../http/idempotency.js";
import type { PortfolioOperations } from "../../portfolio/service.js";
import { createPortfolioRouter } from "./portfolio.js";

const READINESS_TIMEOUT_MS = 2_000;

/** Rejects when a dependency that requests rely on is unusable. */
export type ReadinessCheck = () => Promise<void>;

async function withTimeout(work: Promise<void>, milliseconds: number) {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("Timed out")), milliseconds);
  });
  try {
    await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function createV1Router(
  portfolioOperations?: PortfolioOperations,
  checkReadiness?: ReadinessCheck,
  idempotencyStore?: IdempotencyStore,
) {
const v1Router = Router();

v1Router.get("/", (_request, response) => {
  const body: ApiMetadata = {
    name: "Iuno Investment Assistant API",
    apiVersion: "v1",
    status: "available",
  };

  response.status(200).json(body);
});

v1Router.get("/health", (_request, response) => {
  const body: HealthResponse = {
    status: "ok",
    service: "iuno-api",
    apiVersion: "v1",
    timestamp: new Date().toISOString(),
  };

  response.status(200).json(body);
});

v1Router.get("/ready", async (_request, response) => {
  try {
    if (checkReadiness === undefined) throw new Error("Not configured");
    await withTimeout(checkReadiness(), READINESS_TIMEOUT_MS);
  } catch {
    // The cause can name internal hosts, so the client only learns the state.
    throw new ApiError(
      PROBLEM_CODES.serviceUnavailable,
      "The database is not reachable.",
    );
  }

  const body: ReadinessResponse = {
    status: "ready",
    service: "iuno-api",
    apiVersion: "v1",
    timestamp: new Date().toISOString(),
  };
  response.status(200).set("Cache-Control", "no-store").json(body);
});

v1Router.get("/openapi.json", (_request, response) => {
  response
    .status(200)
    .type("application/vnd.oai.openapi+json")
    .json(createOpenApiDocument());
});

v1Router.use(createPortfolioRouter(portfolioOperations, idempotencyStore));

return v1Router;
}
