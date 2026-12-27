import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

import type { ApiConfig } from "@iuno/config";
import { PROBLEM_CODES } from "@iuno/contracts";
import cors from "cors";
import type { Express, RequestHandler } from "express";
import helmet from "helmet";

import { ApiError } from "./errors.js";

/** Sent by `apps/web/proxy.ts`. */
const PROXY_SECRET_HEADER = "x-iuno-proxy-secret";
const VISITOR_HEADER = "x-iuno-visitor";

/**
 * On Vercel the web app and the API are two projects, and the proxy in front of
 * the API only sees the web app. Everybody would share one address, so a
 * stranger could use up the sign-in attempts of the owner. The web app
 * therefore says who is visiting, and proves with a secret that it is the web app.
 */
function acceptVisitorFromWeb(secret: string): RequestHandler {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  const expected = digest(secret);
  return (request, _response, next) => {
    const visitor = request.get(VISITOR_HEADER) ?? "";
    if (timingSafeEqual(digest(request.get(PROXY_SECRET_HEADER) ?? ""), expected) && isIP(visitor) !== 0) request.headers["x-forwarded-for"] = visitor;
    next();
  };
}

export function configureSecurityMiddleware(
  app: Express,
  config: ApiConfig,
): void {
  if (config.trustProxy !== false) {
    app.set("trust proxy", config.trustProxy);
  }
  if (config.proxySecret !== undefined) app.use(acceptVisitorFromWeb(config.proxySecret));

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
        "Last-Event-ID",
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
}
