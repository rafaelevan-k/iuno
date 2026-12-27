import { safeFields } from "./fields.js";
import { isMetricName, isSpanName, METRICS } from "./names.js";
import { safeFile, safeFunction } from "./errors.js";

type Json = Readonly<Record<string, unknown>>;
type Item = readonly [headers: Json, payload: unknown];
/** What the Sentry SDKs send: the headers, and a list of errors, spans, and metrics. */
export type Envelope = readonly [headers: Json, items: readonly Item[]];

const asObject = (value: unknown): Json => typeof value === "object" && value !== null && !Array.isArray(value) ? value as Json : {};
const asList = (value: unknown): readonly unknown[] => Array.isArray(value) ? value : [];

/** Leaves the keys whose value passes. */
function only(given: unknown, rules: Readonly<Record<string, (value: unknown) => boolean>>): Record<string, unknown> {
  const object = asObject(given);
  return Object.fromEntries(Object.entries(rules).flatMap(([name, isSafe]) => isSafe(object[name]) ? [[name, object[name]]] : []));
}

const text = (pattern: RegExp) => (value: unknown) => typeof value === "string" && pattern.test(value);
const isNumber = (value: unknown) => typeof value === "number" && Number.isFinite(value);
const isFlag = (value: unknown) => typeof value === "boolean";
const isHex = text(/^[0-9a-f]{16,32}$/);
const isTime = (value: unknown) => isNumber(value) || text(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/)(value);
/** What the SDK calls something, such as `auto.browser.onerror`. */
const isLabel = text(/^[a-z_.]{1,60}$/);
const isVersion = text(/^\d{2}\.\d{1,2}\.\d{1,2}$/);
/** The commit that is running. */
const isRelease = text(/^[0-9a-f]{40}$/);
const isEnvironment = text(/^[a-z]{1,30}$/);
const isDecimal = text(/^[01](?:\.\d+)?$/);
const isOneOf = (...allowed: string[]) => (value: unknown) => allowed.some((known) => known === value);

const SDK_ATTRIBUTES = {
  "sentry.op": isLabel,
  "sentry.origin": isLabel,
  "sentry.release": isRelease,
  "sentry.environment": isEnvironment,
  "sentry.sdk.name": isLabel,
  "sentry.sdk.version": isVersion,
  "sentry.trace_lifecycle": isLabel,
  "sentry.segment.id": isHex,
  "sentry.segment.name": isSpanName,
  "sentry.segment.name.source": isLabel,
  "sentry.timestamp.sequence": isNumber,
};

/** Spans and metrics write each attribute as `{ value, type }`. */
function filterAttributes(attributes: unknown): Record<string, unknown> {
  const given = asObject(attributes);
  const values = Object.fromEntries(Object.entries(given).map(([name, attribute]) => [name, asObject(attribute).value]));
  const kept = { ...only(values, SDK_ATTRIBUTES), ...safeFields(values) };
  return Object.fromEntries(Object.entries(kept).map(([name, value]) => [name, { value, type: typeof value === "string" ? "string" : Number.isInteger(value) ? "integer" : "double" }]));
}

/** Libraries make spans of their own as well, and nobody decided what those may say. */
const filterSpan = (span: unknown) => !isSpanName(asObject(span).name) ? [] : [{
  ...only(span, { name: isSpanName, trace_id: isHex, span_id: isHex, parent_span_id: isHex, start_timestamp: isTime, end_timestamp: isTime, is_segment: isFlag, status: isOneOf("ok", "error") }),
  attributes: filterAttributes(asObject(span).attributes),
}];

const filterMetric = (metric: unknown) => !isMetricName(asObject(metric).name) ? [] : [{
  ...only(metric, { timestamp: isTime, trace_id: isHex, span_id: isHex, name: isMetricName, type: isOneOf("counter", "gauge", "distribution"), unit: isOneOf(...Object.values(METRICS).map(({ unit }) => unit)), value: isNumber }),
  attributes: filterAttributes(asObject(metric).attributes),
}];

function filterFrame(frame: unknown) {
  const { filename, function: name } = asObject(frame);
  return { ...only(frame, { lineno: isNumber, colno: isNumber, in_app: isFlag }), filename: safeFile(filename) ?? "?", function: safeFunction(name) ?? "?" };
}

function filterException(exception: unknown) {
  const { type, stacktrace, mechanism } = asObject(exception);
  return {
    // Its message is left out: it quotes what it is about, such as the row that a query refused.
    type: safeFields({ errorType: type }).errorType ?? "Error",
    ...(stacktrace === undefined ? {} : { stacktrace: { frames: asList(asObject(stacktrace).frames).map(filterFrame) } }),
    mechanism: only(mechanism, { handled: isFlag, type: isLabel, exception_id: isNumber, parent_id: isNumber }),
  };
}

const filterEvent = (event: unknown) => ({
  ...only(event, { event_id: isHex, timestamp: isTime, level: isOneOf("fatal", "error"), platform: isLabel, environment: isEnvironment, release: isRelease }),
  // Said by Iuno itself, as Sentry otherwise adds the address that a browser sends from.
  sdk: { ...only(asObject(event).sdk, { name: isLabel, version: isVersion }), settings: { infer_ip: "never" } },
  exception: { values: asList(asObject(asObject(event).exception).values).map(filterException) },
  contexts: { trace: only(asObject(asObject(event).contexts).trace, { trace_id: isHex, span_id: isHex, parent_span_id: isHex }) },
  tags: safeFields(asObject(asObject(event).tags)),
});

/** Many of the same kind in one item. */
const container = (filter: (entry: unknown) => unknown[]) => (payload: unknown) => {
  const items = asList(asObject(payload).items).flatMap(filter);
  return { payload: { ...only(payload, { version: isNumber }), ingest_settings: { infer_ip: "never", infer_user_agent: "never" }, items }, count: items.length };
};

const ITEMS: Readonly<Record<string, (payload: unknown) => { payload: unknown; count?: number }>> = {
  event: (payload) => ({ payload: filterEvent(payload) }),
  span: container(filterSpan),
  trace_metric: container(filterMetric),
};

const filterHeaders = (headers: Json) => ({
  ...only(headers, { event_id: isHex, sent_at: isTime }),
  sdk: only(headers.sdk, { name: isLabel, version: isVersion }),
  ...(headers.trace === undefined ? {} : {
    trace: only(headers.trace, { trace_id: isHex, public_key: isHex, environment: isEnvironment, release: isRelease, transaction: isSpanName, sampled: isOneOf("true", "false"), sample_rand: isDecimal, sample_rate: isDecimal }),
  }),
});

/**
 * The last thing that happens before something is sent to Sentry. It builds a
 * new envelope from what is known to be safe, so whatever else the SDK collects,
 * now or after an update, stays here. Undefined when nothing is left.
 */
export function filterEnvelope([headers, items]: Envelope): Envelope | undefined {
  const kept = items.flatMap(([itemHeaders, payload]): Item[] => {
    const { type } = itemHeaders;
    const filter = typeof type === "string" && Object.hasOwn(ITEMS, type) ? ITEMS[type] : undefined;
    if (filter === undefined) return [];
    const filtered = filter(payload);
    if (filtered.count === 0) return [];
    return [[{ type, ...only(itemHeaders, { content_type: text(/^application\/vnd\.sentry\.items\.[a-z.\-\d]+\+json$/) }), ...(filtered.count === undefined ? {} : { item_count: filtered.count }) }, filtered.payload]];
  });
  return kept.length === 0 ? undefined : [filterHeaders(headers), kept];
}

/** The same transport, which only gets to see what may leave. */
export function withFilter<Transport extends { send: (envelope: never) => PromiseLike<unknown> }>(transport: Transport): Transport {
  return {
    ...transport,
    send: async (envelope: Envelope) => {
      const filtered = filterEnvelope(envelope);
      return filtered === undefined ? {} : transport.send(filtered as never);
    },
  };
}
