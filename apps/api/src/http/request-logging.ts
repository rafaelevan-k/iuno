import { randomUUID } from "node:crypto";

import type { ApiConfig } from "@iuno/config";
import type { RequestHandler } from "express";
import { pinoHttp } from "pino-http";

type LoggableRequest = {
  id?: unknown;
  method?: unknown;
  url?: unknown;
  [key: string]: unknown;
};

type LoggableResponse = {
  statusCode?: unknown;
  [key: string]: unknown;
};

type LoggableError = {
  name?: unknown;
  code?: unknown;
  [key: string]: unknown;
};

const requestIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function serializeHttpRequest(request: LoggableRequest) {
  const url = typeof request.url === "string" ? request.url : "/";
  let path = "/";

  try {
    path = new URL(url, "http://localhost").pathname;
  } catch {
    // Keep the safe fallback and never log an unparsed URL.
  }

  return {
    id: typeof request.id === "string" ? request.id : undefined,
    method: typeof request.method === "string" ? request.method : undefined,
    path,
  };
}

export function serializeHttpResponse(response: LoggableResponse) {
  return {
    statusCode:
      typeof response.statusCode === "number"
        ? response.statusCode
        : undefined,
  };
}

export function serializeHttpError(error: LoggableError) {
  return {
    type: typeof error.name === "string" ? error.name : "Error",
    code: typeof error.code === "string" ? error.code : undefined,
  };
}

export function createRequestLogger(config: ApiConfig): RequestHandler {
  return pinoHttp({
    enabled: config.requestLogging,
    level: config.logLevel,
    base: null,
    wrapSerializers: false,
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "res.headers.set-cookie",
      ],
      censor: "[REDACTED]",
    },
    serializers: {
      req: serializeHttpRequest,
      res: serializeHttpResponse,
      err: serializeHttpError,
    },
    genReqId(request, response) {
      const suppliedId = request.headers["x-request-id"];
      const requestId =
        typeof suppliedId === "string" && requestIdPattern.test(suppliedId)
          ? suppliedId
          : randomUUID();

      response.setHeader("X-Request-Id", requestId);
      return requestId;
    },
    customSuccessMessage: () => "request completed",
    customErrorMessage: () => "request failed",
  }) as RequestHandler;
}
