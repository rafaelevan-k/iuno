import { readApiConfig, type ApiConfig } from "@iuno/config";
import { flushTelemetry } from "@iuno/telemetry/node";
import express, { type Express, type Router } from "express";

import type { Auth } from "./auth/auth.js";
import { createAuthRouter } from "./auth/routes.js";
import type { GetSignInOptions } from "./auth/sign-in-options.js";
import { errorHandler, notFoundHandler } from "./http/errors.js";
import type { EventStreamOptions } from "./http/event-stream.js";
import { createRateLimits, type CreateRateLimitStore } from "./http/rate-limits.js";
import { configureSecurityMiddleware } from "./http/security.js";
import type { Authenticate } from "./http/session.js";
import { traceRequests } from "./http/tracing.js";
import type { CreateUserServices } from "./http/user-services.js";
import { createV1Router, type ReadinessCheck } from "./routes/v1/index.js";

/** For a host that stops the process between requests, but not before this work is done. */
export type StayAwake = (work: Promise<unknown>) => void;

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
  stayAwake?: StayAwake;
};

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const config = options.config ?? readApiConfig();
  const limits = createRateLimits(config, options.createRateLimitStore);

  app.disable("x-powered-by");
  app.set("json escape", true);
  const { stayAwake } = options;
  if (stayAwake) {
    // What is known about a request is only sent once it has been answered.
    app.use((_request, response, next) => {
      stayAwake(new Promise((resolve) => response.once("close", resolve)).then(() => flushTelemetry()));
      next();
    });
  }
  app.use(traceRequests(config));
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
    release: config.release,
    eventStream: options.eventStream,
  }));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
