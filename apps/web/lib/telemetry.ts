import type { BrowserRequest, BrowserTelemetry, Fields } from "@iuno/telemetry/browser";

/** Set when the app is built; `next.config.ts` puts it here. */
const DSN = process.env.SENTRY_DSN;

let started: Promise<BrowserTelemetry> | undefined;

/** Loads the SDK the first time there is something to tell. Nothing that goes wrong here is the user's problem. */
function tell(what: (telemetry: BrowserTelemetry) => void): void {
  if (!DSN) return;
  started ??= import("@iuno/telemetry/browser").then(({ startBrowserTelemetry }) => startBrowserTelemetry({ dsn: DSN, environment: process.env.IUNO_ENVIRONMENT ?? "production", release: process.env.IUNO_RELEASE || undefined }));
  void started.then(what).catch(() => undefined);
}

/** For what should not happen. Its message stays here: only the kind of error and its place in the code are sent. */
export const reportError = (error: unknown, fields?: Fields) => tell((telemetry) => telemetry.reportError(error, fields));

export const recordRequest = (request: BrowserRequest) => tell((telemetry) => telemetry.recordRequest(request));

/** Whatever still waits to be sent. */
export const flushTelemetry = async (): Promise<void> => { await started?.then(({ flush }) => flush()).catch(() => undefined); };

/** What nothing else caught. A page that is left may not come back, so then everything is sent. */
export function watchErrors(): void {
  window.addEventListener("error", ({ error }) => reportError(error));
  window.addEventListener("unhandledrejection", ({ reason }) => reportError(reason));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") void flushTelemetry(); });
}
