import { readApiConfig, type ApiConfig } from "@iuno/config";
import express, { type Express } from "express";

import { errorHandler, notFoundHandler } from "./http/errors.js";
import { createRequestLogger } from "./http/request-logging.js";
import { configureSecurityMiddleware } from "./http/security.js";
import { v1Router } from "./routes/v1/index.js";

export type CreateAppOptions = {
  config?: ApiConfig;
};

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const config = options.config ?? readApiConfig();

  app.disable("x-powered-by");
  app.set("json escape", true);
  app.use(createRequestLogger(config));
  configureSecurityMiddleware(app, config);
  app.use(express.json({ limit: "1mb" }));

  app.use("/v1", v1Router);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
