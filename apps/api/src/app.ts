import { readApiConfig, type ApiConfig } from "@iuno/config";
import express, { type Express } from "express";

import type { Auth } from "./auth/auth.js";
import { createAuthRouter } from "./auth/routes.js";
import { errorHandler, notFoundHandler } from "./http/errors.js";
import type { IdempotencyStore } from "./http/idempotency.js";
import { createRequestLogger } from "./http/request-logging.js";
import { configureSecurityMiddleware } from "./http/security.js";
import type { PortfolioOperations } from "./portfolio/service.js";
import { createV1Router, type ReadinessCheck } from "./routes/v1/index.js";

export type CreateAppOptions = {
  config?: ApiConfig;
  /** Sign-in answers 503 without it. */
  auth?: Pick<Auth, "handler">;
  portfolioOperations?: PortfolioOperations;
  checkReadiness?: ReadinessCheck;
  /** Mutations answer 503 without it. */
  idempotencyStore?: IdempotencyStore;
};

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const config = options.config ?? readApiConfig();

  app.disable("x-powered-by");
  app.set("json escape", true);
  app.use(createRequestLogger(config));
  configureSecurityMiddleware(app, config);
  app.use(createAuthRouter(options.auth));
  app.use(express.json({ limit: "1mb" }));

  app.use("/v1", createV1Router(options.portfolioOperations, options.checkReadiness, options.idempotencyStore));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
