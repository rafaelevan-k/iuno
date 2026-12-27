import { isMethod, isRoute } from "./fields.js";

type Level = "debug" | "info" | "warn" | "error" | "fatal";

/** Everything that can be logged. The text of a log line is one of these names, so it cannot quote anything. */
export const LOG_EVENTS = {
  request_completed: "info",
  request_failed: "error",
  stream_cut_short: "error",
  /** A change was made, but doing it again would not give the same answer. */
  answer_not_kept: "error",
  sign_in_error: "error",
  job_completed: "info",
  job_retried: "warn",
  job_failed: "error",
  job_given_up: "error",
  job_not_dispatched: "error",
  job_not_run: "error",
  job_failure_not_reported: "error",
  jobs_not_checked: "error",
  ai_request_completed: "info",
  ai_request_failed: "warn",
  explanation_failed: "error",
  price_fetch_failed: "warn",
  alerts_not_checked: "error",
  metrics_not_scheduled: "error",
  signals_not_scheduled: "error",
  signals_not_updated: "error",
  sync_change_failed: "error",
  redis_unreachable: "error",
  rate_limit_not_counted: "error",
  page_failed: "error",
  process_crashed: "fatal",
} as const satisfies Record<string, Level>;
export type LogEvent = keyof typeof LOG_EVENTS;
export const isLogEvent = (name: unknown): name is LogEvent => typeof name === "string" && Object.hasOwn(LOG_EVENTS, name);

/** A span of a request is called after its route instead. */
const SPANS = ["request", "job", "recommendation_stage", "ai_request", "price_fetch"] as const;
export type SpanName = (typeof SPANS)[number];

export function isSpanName(name: unknown): name is string {
  if (typeof name !== "string") return false;
  const [method, route, ...rest] = name.split(" ");
  return SPANS.some((known) => known === name) || (rest.length === 0 && isMethod(method) && isRoute(route));
}

/** What is measured. A `distribution` shows percentiles; a `gauge` is how something is now. */
export const METRICS = {
  "request.duration": { kind: "distribution", unit: "millisecond" },
  "job.duration": { kind: "distribution", unit: "millisecond" },
  /** From when it could start until it did. */
  "job.delay": { kind: "distribution", unit: "millisecond" },
  "ai.duration": { kind: "distribution", unit: "millisecond" },
  /** What the request cost whoever runs Iuno, in US dollars. It is not an amount of the user. */
  "ai.cost": { kind: "distribution", unit: "usd" },
  "ai.tokens": { kind: "distribution", unit: "token" },
  "price.fetch": { kind: "count", unit: "price" },
  /** Of the latest price of what somebody holds. */
  "price.age": { kind: "gauge", unit: "hour" },
  "sync.change": { kind: "count", unit: "change" },
} as const satisfies Record<string, { kind: "count" | "distribution" | "gauge"; unit: string }>;
export type MetricName = keyof typeof METRICS;
export const isMetricName = (name: unknown): name is MetricName => typeof name === "string" && Object.hasOwn(METRICS, name);
