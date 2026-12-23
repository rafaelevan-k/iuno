import { readApiConfig, type ApiConfig } from "@iuno/config";
import express, { type Express, type Router } from "express";

import type { Auth } from "./auth/auth.js";
import { createAuthRouter } from "./auth/routes.js";
import type { GetSignInOptions } from "./auth/sign-in-options.js";
import { errorHandler, notFoundHandler } from "./http/errors.js";
import type { EventStreamOptions } from "./http/event-stream.js";
import { createRateLimits, type CreateRateLimitStore } from "./http/rate-limits.js";
import { createRequestLogger } from "./http/request-logging.js";
import { configureSecurityMiddleware } from "./http/security.js";
import type { Authenticate } from "./http/session.js";
import type { CreateUserServices } from "./http/user-services.js";
import { createV1Router, type ReadinessCheck } from "./routes/v1/index.js";

export type CreateAppOptions = {
  config?: ApiConfig;
  /** Sign-in answers 503 without it. */
  auth?: Pick<Auth, "handler">;
  /** Everything that needs a session answers 503 without it. */
  authenticate?: Authenticate;
  getSignInOptions?: GetSignInOptions;
  createUserServices?: CreateUserServices;
  checkReadiness?: ReadinessCheck;
  /** Rate limits are counted per process without it. */
  createRateLimitStore?: CreateRateLimitStore;
  /** For answers that stay open. */
  eventStream?: Partial<EventStreamOptions>;
  /** Receives work from outside. It checks who is calling by itself. */
  jobWorkerRouter?: Router;
};

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const config = options.config ?? readApiConfig();
  const limits = createRateLimits(config, options.createRateLimitStore);

  app.disable("x-powered-by");
  app.set("json escape", true);
  app.use(createRequestLogger(config));
  configureSecurityMiddleware(app, config);
  app.use(createAuthRouter(limits.signIn, options.auth));
  if (options.jobWorkerRouter) app.use(options.jobWorkerRouter);
  app.use("/v1", createV1Router({
    limits,
    trustedOrigins: config.corsAllowedOrigins,
    authenticate: options.authenticate,
    getSignInOptions: options.getSignInOptions,
    createUserServices: options.createUserServices,
    checkReadiness: options.checkReadiness,
    eventStream: options.eventStream,
  }));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
