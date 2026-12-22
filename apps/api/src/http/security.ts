import type { ApiConfig } from "@iuno/config";
import { PROBLEM_CODES } from "@iuno/contracts";
import cors from "cors";
import type { Express } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";

import { ApiError } from "./errors.js";

export function configureSecurityMiddleware(
  app: Express,
  config: ApiConfig,
): void {
  if (config.trustProxy !== false) {
    app.set("trust proxy", config.trustProxy);
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: "same-site" },
    }),
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (
          origin === undefined ||
          config.corsAllowedOrigins.includes(origin)
        ) {
          callback(null, true);
          return;
        }

        callback(new ApiError(PROBLEM_CODES.corsOriginDenied));
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: [
        "Authorization",
        "Content-Type",
        "Idempotency-Key",
        "If-Match",
        "X-Request-Id",
      ],
      exposedHeaders: [
        "ETag",
        "Idempotency-Replayed",
        "RateLimit",
        "RateLimit-Policy",
        "Retry-After",
        "X-Request-Id",
      ],
      maxAge: 600,
    }),
  );

  app.use(
    rateLimit({
      // This per-process store is an initial guard. Replace it with the shared
      // Redis store when the API is deployed across multiple instances.
      windowMs: config.rateLimitWindowMs,
      limit: config.rateLimitMax,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      skip: (request) => request.path === "/v1/health",
      handler: (_request, _response, next) => {
        next(new ApiError(PROBLEM_CODES.rateLimitExceeded));
      },
    }),
  );
}
