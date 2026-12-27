import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { startBrowserTelemetry, type BrowserTelemetry } from "./browser.js";
import { findSecrets, SECRETS, startFakeSentry, type FakeSentry } from "./testing/index.js";

const TRACE = "0b6a4f0e-4c1d-4e2f-8a7b-6c5d4e3f2a1b";
const query = new URLSearchParams(SECRETS).toString();

describe("what the browser tells", () => {
  let sentry: FakeSentry;
  let telemetry: BrowserTelemetry;

  beforeAll(async () => {
    sentry = await startFakeSentry();
    telemetry = startBrowserTelemetry({ dsn: sentry.dsn, environment: "test", release: "a".repeat(40) });
  });
  beforeEach(() => { sentry.received.length = 0; });
  afterAll(() => sentry.close());

  it("puts a request in the trace that the server continues", async () => {
    telemetry.recordRequest({ traceId: TRACE, method: "POST", address: `/v1/goals/${TRACE}/scenarios?${query}`, startedAt: Date.now() - 250, durationMs: 250.4, status: 201 });
    telemetry.recordRequest({ traceId: TRACE, method: "GET", address: "/v1/goals", startedAt: Date.now() - 90, durationMs: 90, errorCode: "NETWORK" });
    await telemetry.flush();
    const spans = sentry.spans();
    expect(spans).toMatchObject([
      { name: "POST /v1/goals/:id/scenarios", trace_id: TRACE.replaceAll("-", ""), parent_span_id: "8a7b6c5d4e3f2a1b", status: "ok", attributes: { status: { value: 201 }, durationMs: { value: 250 } } },
      { name: "GET /v1/goals", status: "error", attributes: { errorCode: { value: "NETWORK" } } },
    ]);
    expect(findSecrets(sentry.received.join("\n"))).toEqual([]);
  });

  it("tells the kind and the place of an error, and nothing that it quotes", async () => {
    const error = Object.assign(new TypeError(`Cannot show ${SECRETS.incomeShown}`, { cause: new Error(JSON.stringify(SECRETS)) }), { ...SECRETS, name: "TypeError", code: "INVALID_RESPONSE" });
    telemetry.reportError(error, { traceId: TRACE, route: "/v1/goals", ...({ note: SECRETS.journal } as object) });
    telemetry.reportError(SECRETS.journal);
    telemetry.reportError({ ...SECRETS });
    await telemetry.flush();
    const [first, ...others] = sentry.errors();
    expect(first).toMatchObject({ tags: { traceId: TRACE, route: "/v1/goals", errorCode: "INVALID_RESPONSE" }, release: "a".repeat(40), environment: "test" });
    expect(JSON.stringify(first)).toContain("TypeError");
    expect(JSON.stringify(first)).toContain("packages/telemetry/src/browser.test.ts");
    expect(others).toHaveLength(2);
    expect(findSecrets(sentry.received.join("\n"))).toEqual([]);
  });

  it("leaves out a request that it cannot name", async () => {
    telemetry.recordRequest({ traceId: SECRETS.token, method: "GET", address: "/v1/goals", startedAt: Date.now(), durationMs: 1, status: 200 });
    telemetry.recordRequest({ traceId: TRACE, method: SECRETS.name, address: "/v1/goals", startedAt: Date.now(), durationMs: 1, status: 200 });
    await telemetry.flush();
    expect(sentry.received).toEqual([]);
  });
});
