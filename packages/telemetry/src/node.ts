import { AsyncLocalStorage } from "node:async_hooks";

import { context, ROOT_CONTEXT, SpanStatusCode, trace, TraceFlags } from "@opentelemetry/api";
import { pino, type DestinationStream, type LevelWithSilent } from "pino";

import { withFilter } from "./envelope.js";
import { describeError } from "./errors.js";
import { safeFields, type Fields } from "./fields.js";
import { isLogEvent, isSpanName, LOG_EVENTS, METRICS, type LogEvent, type MetricName, type SpanName } from "./names.js";

export { safeFields, type Fields } from "./fields.js";
export type { LogEvent, MetricName, SpanName } from "./names.js";

export type TelemetryOptions = Readonly<{
  logLevel?: LevelWithSilent;
  /** Where log lines go instead of the output of the process. */
  destination?: DestinationStream;
  /** Without it nothing is sent anywhere, and the SDK is not even loaded. */
  sentry?: Readonly<{ dsn: string; environment: string; release?: string | undefined }> | undefined;
  /** Whether spans and metrics are sent, besides errors. */
  tracing?: boolean;
}>;

const createLogger = ({ logLevel = "info", destination }: Pick<TelemetryOptions, "logLevel" | "destination">) =>
  pino({ level: logLevel, base: null, formatters: { level: (label) => ({ level: label }) }, timestamp: pino.stdTimeFunctions.isoTime }, destination ?? pino.destination({ sync: true }));

let logger = createLogger({});
let sentry: typeof import("@sentry/node") | undefined;

/** Call it once, before any work begins. */
export async function startTelemetry({ logLevel, destination, sentry: target, tracing = true }: TelemetryOptions): Promise<void> {
  logger = createLogger({ ...(logLevel && { logLevel }), ...(destination && { destination }) });
  if (target === undefined) return;
  sentry = await import("@sentry/node");
  const { initWithoutDefaultIntegrations, linkedErrorsIntegration, makeNodeTransport } = sentry;
  // The integrations that come with the SDK read requests, queries, and the
  // console. Iuno says itself what happened, so none of them is needed.
  initWithoutDefaultIntegrations({
    dsn: target.dsn,
    environment: target.environment,
    release: target.release,
    integrations: [linkedErrorsIntegration()],
    enableOpenTelemetrySetup: true,
    enableRuntimeChannelInjection: false,
    ...(tracing && { tracesSampleRate: 1 }),
    tracePropagationTargets: [],
    includeServerName: false,
    sendClientReports: false,
    maxBreadcrumbs: 0,
    transport: (options) => withFilter(makeNodeTransport(options)),
  });
}

/** Sends what is still waiting. */
export async function flushTelemetry(timeoutMs = 2_000): Promise<void> {
  await sentry?.flush(timeoutMs);
}

const traces = new AsyncLocalStorage<string>();

/** The ID that everything belongs to that one request set in motion, also what happens after its answer. */
export const currentTraceId = (): string | undefined => traces.getStore();

/** Runs work as a part of that trace. OpenTelemetry writes the same ID without its dashes. */
export function inTrace<Result>(traceId: string, work: () => Result): Result {
  const { traceId: id } = safeFields({ traceId });
  if (id === undefined) return traces.run(traceId, work);
  const hex = id.replaceAll("-", "").toLowerCase();
  // Nobody knows which span came before, and a trace needs one: this one stands for whoever started it.
  const origin = trace.setSpanContext(ROOT_CONTEXT, { traceId: hex, spanId: hex.slice(16), traceFlags: TraceFlags.SAMPLED, isRemote: true });
  return traces.run(id, () => context.with(origin, work));
}

export type SpanNotes = Readonly<{
  add: (fields: Fields) => void;
  /** For what only shows on the way. */
  rename: (name: string) => void;
  /** It ended badly, although nothing was thrown. */
  fail: () => void;
}>;

/** Measures work as a part of the trace. Without Sentry it only does the work. */
export function withSpan<Result>(name: SpanName, fields: Fields, work: (span: SpanNotes) => Promise<Result>): Promise<Result> {
  return trace.getTracer("iuno").startActiveSpan(name, { attributes: { ...safeFields(fields) } }, async (span) => {
    const add = (more: Fields) => void span.setAttributes({ ...safeFields(more) });
    const fail = () => void span.setStatus({ code: SpanStatusCode.ERROR });
    try {
      return await work({ add, fail, rename: (better) => { if (isSpanName(better)) span.updateName(better); } });
    } catch (error) {
      const { errorType, errorCode } = describeError(error);
      add({ errorType, errorCode });
      fail();
      throw error;
    } finally {
      span.end();
    }
  });
}

/** The only way to a log. An error is told by its kind and place, never by its message. */
export function log(event: LogEvent, fields: Fields = {}, error?: unknown): void {
  if (!isLogEvent(event)) return;
  const { stack = [], ...kind } = error === undefined ? {} : describeError(error);
  logger[LOG_EVENTS[event]]({ ...safeFields({ traceId: currentTraceId(), ...fields, ...kind }), ...(stack.length > 0 && { stack }) }, event);
}

/** For what should not happen: logs it, and tells Sentry. */
export function reportError(event: LogEvent, error: unknown, fields: Fields = {}): void {
  log(event, fields, error);
  const { errorCode } = describeError(error);
  sentry?.captureException(error, { tags: { ...safeFields({ traceId: currentTraceId(), ...fields, errorCode }) } });
}

export function recordMetric(name: MetricName, value: number, fields: Fields = {}): void {
  if (!Number.isFinite(value)) return;
  const { kind, unit } = METRICS[name];
  sentry?.metrics[kind](name, value, { unit, attributes: { ...safeFields(fields) } });
}

/** Node.js prints the message of an error that nobody caught. This tells the same without it, and then stops as Node.js would. */
export function reportCrashes(): void {
  const crash = (error: unknown) => {
    reportError("process_crashed", error);
    void flushTelemetry().finally(() => process.exit(1));
  };
  process.on("uncaughtException", crash);
  process.on("unhandledRejection", crash);
}
