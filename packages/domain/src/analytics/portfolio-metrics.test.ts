import { describe, expect, it } from "vitest";

import {
  calculateAllocation,
  calculatePortfolioPerformance,
} from "./portfolio-metrics.js";

describe("calculatePortfolioPerformance", () => {
  it("calculates return, CAGR, volatility, and peak-to-trough drawdown", () => {
    const result = calculatePortfolioPerformance(
      [
        { asOf: "2024-01-01T00:00:00Z", value: 100 },
        { asOf: "2024-07-01T00:00:00Z", value: 120 },
        { asOf: "2025-01-01T00:00:00Z", value: 90 },
        { asOf: "2026-01-01T00:00:00Z", value: 121 },
      ],
      12,
    );

    expect(result.totalReturn).toBeCloseTo(0.21, 10);
    expect(result.cagr).toBeCloseTo(0.1, 3);
    expect(result.annualizedVolatility).not.toBeNull();
    expect(result.maxDrawdown).toEqual({
      ratio: -0.25,
      peakAsOf: "2024-07-01T00:00:00Z",
      troughAsOf: "2025-01-01T00:00:00Z",
    });
  });

  it("returns nullable duration metrics for a single point", () => {
    expect(
      calculatePortfolioPerformance([
        { asOf: "2026-01-01T00:00:00Z", value: 100 },
      ]),
    ).toEqual({
      totalReturn: 0,
      cagr: null,
      annualizedVolatility: null,
      maxDrawdown: {
        ratio: 0,
        peakAsOf: "2026-01-01T00:00:00Z",
        troughAsOf: "2026-01-01T00:00:00Z",
      },
    });
  });

  it("removes contributions from time-weighted performance", () => {
    const result = calculatePortfolioPerformance(
      [
        { asOf: "2026-01-01T00:00:00Z", value: 100 },
        {
          asOf: "2026-02-01T00:00:00Z",
          value: 200,
          netExternalFlow: 100,
        },
        { asOf: "2026-03-01T00:00:00Z", value: 220 },
      ],
      12,
    );

    expect(result.totalReturn).toBeCloseTo(0.1, 12);
    expect(result.maxDrawdown.ratio).toBe(0);
  });

  it("rejects invalid and non-chronological series", () => {
    expect(() => calculatePortfolioPerformance([])).toThrow(/at least one/u);
    expect(() =>
      calculatePortfolioPerformance([
        { asOf: "2026-01-02T00:00:00Z", value: 100 },
        { asOf: "2026-01-01T00:00:00Z", value: 110 },
      ]),
    ).toThrow(/strictly chronological/u);
    expect(() =>
      calculatePortfolioPerformance([
        { asOf: "2026-01-01T00:00:00", value: 100 },
      ]),
    ).toThrow(/explicit UTC offset/u);
    expect(() =>
      calculatePortfolioPerformance([
        { asOf: "2026-01-01T00:00:00Z", value: 0 },
      ]),
    ).toThrow(/positive finite/u);
    expect(() =>
      calculatePortfolioPerformance([
        { asOf: "2026-01-01T00:00:00Z", value: 100 },
        {
          asOf: "2026-01-02T00:00:00Z",
          value: 100,
          netExternalFlow: 100,
        },
      ]),
    ).toThrow(/flowAdjustedClosingValue/u);
  });
});

describe("calculateAllocation", () => {
  it("calculates weights and concentration without converting money to float", () => {
    const huge = 10n ** 100n;
    const result = calculateAllocation([
      { key: "bonds", marketValueMinor: 6n * huge },
      { key: "equity", marketValueMinor: 3n * huge },
      { key: "cash", marketValueMinor: huge },
    ]);

    expect(result.totalMarketValueMinor).toBe(10n * huge);
    expect(result.weights.map(({ weight }) => weight)).toEqual([0.6, 0.3, 0.1]);
    expect(result.concentration.largestPositionWeight).toBe(0.6);
    expect(result.concentration.herfindahlHirschmanIndex).toBeCloseTo(0.46, 12);
    expect(result.concentration.effectivePositionCount).toBeCloseTo(1 / 0.46, 12);
  });

  it("rejects empty, duplicate, negative, and zero-total allocations", () => {
    expect(() => calculateAllocation([])).toThrow(/at least one/u);
    expect(() =>
      calculateAllocation([
        { key: "cash", marketValueMinor: 1n },
        { key: "cash", marketValueMinor: 2n },
      ]),
    ).toThrow(/duplicate/u);
    expect(() =>
      calculateAllocation([{ key: "cash", marketValueMinor: -1n }]),
    ).toThrow(/non-negative/u);
    expect(() =>
      calculateAllocation([{ key: "cash", marketValueMinor: 0n }]),
    ).toThrow(/must be positive/u);
  });
});
