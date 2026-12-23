import { describe, expect, it } from "vitest";

import { calculateAllocation } from "./allocation.js";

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
