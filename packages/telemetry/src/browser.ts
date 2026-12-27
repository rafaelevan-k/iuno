import { captureException, continueTrace, dedupeIntegration, flush, init, linkedErrorsIntegration, makeFetchTransport, startInactiveSpan } from "@sentry/browser";

import { withFilter } from "./envelope.js";
import { describeError } from "./errors.js";
import { safeFields, safePath, type Fields } from "./fields.js";

export type { Fields } from "./fields.js";

export type BrowserRequest = Readonly<{
  traceId: string;
  method: string;
  address: string;
  /** Since 1970, as `Date.now()` tells it. */
  startedAt: number;
  durationMs: number;
  /** Missing when nobody answered. */
  status?: number | undefined;
  errorCode?: string | undefined;
}>;

export type BrowserTelemetry = Readonly<{
  reportError: (error: unknown, fields?: Fields) => void;
  /** How long it took for whoever waited, next to what the server measured. */
  recordRequest: (request: BrowserRequest) => void;
  /** Sends what is still waiting. */
  flush: () => Promise<void>;
}>;

/** Load this only when there is a DSN: the SDK is larger than most pages. */
export function startBrowserTelemetry({ dsn, environment, release }: { dsn: string; environment: string; release?: string | undefined }): BrowserTelemetry {
  init({
    dsn,
    environment,
    release,
    // Those that come with the SDK read what is clicked, typed, printed, and visited.
    defaultIntegrations: false,
    integrations: [linkedErrorsIntegration(), dedupeIntegration()],
    tracesSampleRate: 1,
    tracePropagationTargets: [],
    sendClientReports: false,
    maxBreadcrumbs: 0,
    transport: (options) => withFilter(makeFetchTransport(options)),
  });
  return {
    reportError(error, fields = {}) {
      captureException(error, { tags: { ...safeFields({ ...fields, errorCode: describeError(error).errorCode }) } });
    },
    recordRequest({ traceId, method, address, startedAt, durationMs, status, errorCode }) {
      const fields = safeFields({ traceId, method, route: safePath(address), status, errorCode, durationMs: Math.round(durationMs) });
      if (fields.traceId === undefined || fields.method === undefined || fields.route === undefined) return;
      const hex = fields.traceId.replaceAll("-", "").toLowerCase();
      // The same made-up first span as on the server, so both hang from it.
      continueTrace({ sentryTrace: `${hex}-${hex.slice(16)}-1`, baggage: undefined }, () => {
        const span = startInactiveSpan({ name: `${fields.method} ${fields.route}`, startTime: startedAt / 1_000, attributes: { ...fields } });
        if (status === undefined || status >= 500) span.setStatus({ code: 2 });
        span.end((startedAt + durationMs) / 1_000);
      });
    },
    flush: async () => { await flush(2_000); },
  };
}
