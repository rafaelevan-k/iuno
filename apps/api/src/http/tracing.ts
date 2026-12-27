import { randomUUID } from "node:crypto";

import { inTrace, log, recordMetric, reportError, withSpan } from "@iuno/telemetry/node";
import type { Request, RequestHandler, Response } from "express";

const TRACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** Asked all day long by whoever watches over the process, so only their failures say anything. */
const CHECKS = new Set(["/v1/health", "/v1/ready"]);

/** What the error handler found out about an answer, for whoever logs the request. */
type Failure = Readonly<{ errorCode: string; /** Only when nobody expected it. */ error?: unknown }>;
export const noteFailure = (response: Response, failure: Failure) => void (response.locals.failure = failure);

/** The trace that a request is a part of. Everything it sets in motion carries the same one. */
export const traceIdOf = (response: Response): string => String(response.locals.traceId);

/**
 * The address as it is in the code, with names where the values are. An error
 * leaves the router of a route before this looks, so its mount point is gone.
 */
function routeOf(request: Request): string | undefined {
  const path: unknown = request.route?.path;
  if (typeof path !== "string") return undefined;
  return /^\/(?:v1|api)\b/.test(path) ? path : `/v1${path === "/" ? "" : path}`;
}

/**
 * Gives each request a trace, which the browser can begin, and tells how it
 * ended. What was asked, sent, and answered is nobody's business here.
 */
export function traceRequests({ requestLogging }: { requestLogging: boolean }): RequestHandler {
  return (request, response, next) => {
    const supplied = request.get("X-Request-Id") ?? "";
    const traceId = TRACE_ID.test(supplied) ? supplied : randomUUID();
    response.locals.traceId = traceId;
    response.setHeader("X-Request-Id", traceId);
    const { method } = request;
    const isCheck = CHECKS.has(request.path);
    const startedAt = performance.now();

    const report = () => {
      const { failure } = response.locals as { failure?: Failure };
      const { statusCode: status } = response;
      const fields = {
        method, route: routeOf(request), status, errorCode: failure?.errorCode, durationMs: Math.round(performance.now() - startedAt),
        // The client did not wait for the end, which is how a stream of events always ends.
        outcome: response.writableFinished ? undefined : "left_early",
      };
      if (failure?.error !== undefined) reportError("request_failed", failure.error, { ...fields, errorCode: undefined });
      else if (status >= 500) log("request_failed", fields);
      else if (requestLogging && !isCheck) log("request_completed", fields);
      return fields;
    };

    inTrace(traceId, () => {
      if (isCheck) {
        response.once("close", report);
        next();
        return;
      }
      void withSpan("request", { method }, async ({ add, fail, rename }) => {
        await new Promise<void>((resolve) => {
          response.once("close", resolve);
          next();
        });
        const { durationMs, ...fields } = report();
        add(fields);
        rename(`${method} ${fields.route}`);
        if (fields.status >= 500) fail();
        const isStream = String(response.getHeader("Content-Type")).startsWith("text/event-stream");
        if (!isStream) recordMetric("request.duration", durationMs, { method, route: fields.route, status: fields.status });
      });
    });
  };
}
