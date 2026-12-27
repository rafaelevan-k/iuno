import type { Instrumentation } from "next";

/** Such as `/(product)/goals/[id]/page`, which the address calls `/goals/:id`. */
const routeOf = (file: string) => file.replace(/\/\([^)]*\)|\/page$/g, "").replace(/\[+(?:\.{3})?(\w+)\]+/g, ":$1") || "/";

/** For the server that makes the pages. It loads no data of the user, so there is nothing to trace: only its errors are told. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.SENTRY_DSN) return;
  const { startTelemetry } = await import("@iuno/telemetry/node");
  await startTelemetry({ sentry: { dsn: process.env.SENTRY_DSN, environment: process.env.IUNO_ENVIRONMENT ?? "production", release: process.env.IUNO_RELEASE || undefined }, tracing: false });
}

export const onRequestError: Instrumentation.onRequestError = async (error, { method }, { routePath }) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { flushTelemetry, reportError } = await import("@iuno/telemetry/node");
  reportError("page_failed", error, { method, route: routeOf(routePath) });
  await flushTelemetry();
};
