import { describe, expect, it } from "vitest";

import { evaluateFreshnessGate } from "./stale-data.js";

const hour = 60 * 60 * 1_000;

describe("evaluateFreshnessGate", () => {
  it("allows a snapshot exactly at the freshness boundary", () => {
    expect(
      evaluateFreshnessGate({
        asOf: "2026-08-03T01:00:00Z",
        evaluatedAt: "2026-08-03T02:00:00Z",
        maxAgeMs: hour,
      }),
    ).toEqual({
      status: "fresh",
      allowUse: true,
      ageMs: hour,
      maxAgeMs: hour,
      reason: "snapshot_is_fresh",
    });
  });

  it("blocks a stale snapshot", () => {
    expect(
      evaluateFreshnessGate({
        asOf: "2026-08-03T00:00:00Z",
        evaluatedAt: "2026-08-03T02:00:00Z",
        maxAgeMs: hour,
      }),
    ).toMatchObject({
      status: "stale",
      allowUse: false,
      ageMs: 2 * hour,
      reason: "snapshot_is_stale",
    });
  });

  it("blocks future data beyond tolerance and accepts clock skew within it", () => {
    expect(
      evaluateFreshnessGate({
        asOf: "2026-08-03T02:01:00Z",
        evaluatedAt: "2026-08-03T02:00:00Z",
        maxAgeMs: hour,
      }),
    ).toMatchObject({
      status: "invalid",
      allowUse: false,
      ageMs: -60_000,
      reason: "snapshot_is_from_future",
    });
    expect(
      evaluateFreshnessGate({
        asOf: "2026-08-03T02:01:00Z",
        evaluatedAt: "2026-08-03T02:00:00Z",
        maxAgeMs: hour,
        futureToleranceMs: 60_000,
      }),
    ).toMatchObject({ status: "fresh", allowUse: true, ageMs: 0 });
  });

  it("rejects invalid thresholds and ambiguous timestamps", () => {
    expect(() =>
      evaluateFreshnessGate({
        asOf: "2026-08-03T00:00:00Z",
        evaluatedAt: "2026-08-03T01:00:00Z",
        maxAgeMs: -1,
      }),
    ).toThrow(/non-negative safe integer/u);
    expect(() =>
      evaluateFreshnessGate({
        asOf: "2026-08-03T00:00:00",
        evaluatedAt: "2026-08-03T01:00:00Z",
        maxAgeMs: hour,
      }),
    ).toThrow(/explicit UTC offset/u);
  });
});
