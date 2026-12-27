import { randomUUID } from "node:crypto";

import { trace } from "@opentelemetry/api";
import * as Sentry from "@sentry/node";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { currentTraceId, flushTelemetry, inTrace, log, recordMetric, reportError, startTelemetry, withSpan, type Fields, type LogEvent, type MetricName, type SpanName } from "./node.js";
import { findSecrets, SECRETS, startFakeSentry, type FakeSentry } from "./testing/index.js";

let lines: string[] = [];
const destination = { write: (line: string) => void lines.push(line) };
const logged = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);
const everything = { ...SECRETS } as unknown as Fields;

beforeEach(() => { lines = []; });

describe("without Sentry", () => {
  beforeAll(() => startTelemetry({ destination }));

  it("still does the work, and still knows what it belongs to", async () => {
    const traceId = randomUUID();
    expect(currentTraceId()).toBeUndefined();
    const seen = await inTrace(traceId, () => withSpan("job", {}, async ({ add, fail, rename }) => {
      add({ outcome: "succeeded" });
      rename("GET /v1/goals");
      fail();
      recordMetric("job.duration", 5);
      await new Promise((resolve) => setImmediate(resolve));
      log("job_completed", { jobType: "refresh_prices", durationMs: 5 });
      return currentTraceId();
    }));
    expect(seen).toBe(traceId);
    expect(logged()).toEqual([{ level: "info", time: expect.any(String), traceId, durationMs: 5, jobType: "refresh_prices", msg: "job_completed" }]);
    await flushTelemetry();
  });

  it("writes an error without its message", () => {
    reportError("job_failed", new Error(SECRETS.journal), { jobType: "refresh_prices" });
    expect(logged()).toMatchObject([{ level: "error", errorType: "Error", jobType: "refresh_prices", msg: "job_failed", stack: expect.arrayContaining([expect.stringContaining("node.test.ts")]) }]);
    expect(findSecrets(lines.join(""))).toEqual([]);
  });

  it("writes nothing that is not on a list", () => {
    log("job_failed", everything, Object.assign(new Error(SECRETS.income), { ...SECRETS }));
    log(SECRETS.journal as LogEvent, everything);
    expect(lines).toHaveLength(1);
    expect(findSecrets(lines.join(""))).toEqual([]);
  });
});

describe("with Sentry", () => {
  const release = "0b6a4f0e4c1d4e2f8a7b6c5d4e3f2a1b0b6a4f0e";
  let sentry: FakeSentry;
  beforeAll(async () => {
    sentry = await startFakeSentry();
    await startTelemetry({ destination, sentry: { dsn: sentry.dsn, environment: "test", release } });
  });
  beforeEach(() => { sentry.received.length = 0; });
  afterAll(async () => { await Sentry.close(1_000); await sentry.close(); });

  it("puts everything that one request sets in motion in one trace", async () => {
    const traceId = randomUUID();
    await inTrace(traceId, () => withSpan("request", { method: "POST" }, async ({ rename }) => {
      rename("POST /v1/recommendation-requests");
      await withSpan("ai_request", { provider: "openai", purpose: "recommendation" }, async ({ fail }) => { fail(); });
      reportError("job_failed", new TypeError("x"), { jobType: "create_recommendation" });
      recordMetric("ai.cost", 0.0123, { provider: "openai" });
    }));
    await flushTelemetry();

    const hex = traceId.replaceAll("-", "");
    const spans = sentry.spans();
    const request = spans.find(({ name }) => name === "POST /v1/recommendation-requests")!;
    expect(spans).toHaveLength(2);
    expect(spans.find(({ name }) => name === "ai_request")).toMatchObject({ trace_id: hex, parent_span_id: request.span_id, status: "error", attributes: { provider: { value: "openai" } } });
    expect(request).toMatchObject({ trace_id: hex, is_segment: true, status: "ok", attributes: { method: { value: "POST" } } });
    expect(sentry.errors()).toMatchObject([{ exception: { values: [{ type: "TypeError" }] }, contexts: { trace: { trace_id: hex } }, tags: { traceId, jobType: "create_recommendation" }, environment: "test", release }]);
    expect(sentry.metrics()).toMatchObject([{ name: "ai.cost", type: "distribution", unit: "usd", value: 0.0123, trace_id: hex, attributes: { provider: { value: "openai" } } }]);
  });

  it("lets no financial data out, wherever it gets in", async () => {
    const secretError = Object.assign(new Error(`${SECRETS.journal} ${SECRETS.income}`, { cause: new Error(`params: ${Object.values(SECRETS).join(",")}`) }), { ...SECRETS });
    await inTrace(SECRETS.token, () => withSpan("job", everything, async ({ add, rename }) => {
      add(everything);
      rename(SECRETS.goal);
      reportError("job_failed", secretError, everything);
      for (const secret of Object.values(SECRETS)) {
        recordMetric("sync.change", 1, { outcome: secret, provider: secret });
        await withSpan(secret as SpanName, everything, async () => { throw secretError; }).catch(() => undefined);
      }
      expect(() => recordMetric(SECRETS.goal as MetricName, 1)).toThrow();
      // What a library or a careless line of code could do with the SDKs directly.
      trace.getTracer("a library").startSpan(`SELECT '${SECRETS.goal}'`, { attributes: { ...SECRETS } }).end();
      Sentry.setUser({ email: SECRETS.email, username: SECRETS.name });
      Sentry.setExtras({ ...SECRETS });
      Sentry.setTags({ ...SECRETS });
      Sentry.setContext("form", { ...SECRETS });
      Sentry.addBreadcrumb({ message: SECRETS.journal, data: { ...SECRETS } });
      Sentry.captureMessage(SECRETS.journal);
      Sentry.captureException(secretError, { extra: { ...SECRETS } });
      Sentry.logger.info(SECRETS.journal, { ...SECRETS });
    }));
    await flushTelemetry();
    expect(sentry.errors().length).toBeGreaterThanOrEqual(2);
    expect(sentry.metrics().length).toBe(Object.keys(SECRETS).length);
    expect(sentry.spans().length).toBeGreaterThanOrEqual(1);
    expect(findSecrets([...sentry.received, ...lines].join("\n"))).toEqual([]);
  });
});
