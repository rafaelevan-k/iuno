import { describe, expect, it } from "vitest";

import { safeFields, safePath } from "./fields.js";
import { SECRETS } from "./testing/secrets.js";

const traceId = "0b6a4f0e-4c1d-4e2f-8a7b-6c5d4e3f2a1b";

describe("the fields that may leave", () => {
  it("lets through what is on the list", () => {
    const fields = {
      traceId, jobId: traceId, method: "POST", route: "/v1/goals/:goalId", status: 503, durationMs: 1_250, delayMs: 0, attempt: 2,
      errorType: "TypeError", errorCode: "23505", jobType: "create_recommendation", outcome: "succeeded", stage: "scoring",
      purpose: "assistant", provider: "openai", assetClass: "money_market_fund",
    } as const;
    expect(safeFields(fields)).toEqual(fields);
  });

  it("drops a field that nobody decided about", () => {
    expect(safeFields({ status: 200, amount: 5_000_000, body: {}, query: "a", email: SECRETS.email, headers: {} })).toEqual({ status: 200 });
    expect(safeFields(undefined)).toEqual({});
  });

  it.each(Object.entries(SECRETS))("drops the %s from every field, whatever it is called", (_kind, secret) => {
    const names = ["traceId", "jobId", "method", "route", "status", "errorType", "errorCode", "jobType", "outcome", "stage", "purpose", "provider", "assetClass"];
    expect(safeFields(Object.fromEntries(names.map((name) => [name, secret])))).toEqual({});
    expect(safeFields(Object.fromEntries(names.map((name) => [name, { nested: secret }])))).toEqual({});
  });

  it("does not take an amount for a time or a status", () => {
    expect(safeFields({ status: 17_654_321, durationMs: 176_543_210, attempt: 5_000, delayMs: 0.5, errorCode: "50000" })).toEqual({});
  });
});

describe("the address of a page or a request", () => {
  it("keeps its words and masks its IDs", () => {
    expect(safePath(`/v1/goals/${traceId}/contributions`)).toBe("/v1/goals/:id/contributions");
    expect(safePath("/")).toBe("/");
  });

  it("drops the query, the host, and whatever is not a word", () => {
    expect(safePath(`https://iuno.example.com/explore?search=${encodeURIComponent(SECRETS.search)}#x`)).toBe("/explore");
    expect(safePath(`/v1/people/${SECRETS.email}/${SECRETS.income}/${encodeURIComponent(SECRETS.journal)}`)).toBe("/v1/people/:value/:value/:value");
  });
});
