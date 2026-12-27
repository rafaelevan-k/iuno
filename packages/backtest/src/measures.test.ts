import { describe, expect, it } from "vitest";
import { compare, countKeptPairs, measure, type Measures } from "./measures.js";
import type { Run, Step } from "./simulate.js";
import { rupiah } from "./testing/market.js";

const step = (on: string, overrides: Partial<Step> = {}): Step => ({ on, action: "CONSIDER_BUY", rankings: {}, orders: [], targetGap: null, isOverLimit: false, annualCost: null, ...overrides });
const day = (date: string, value: number, deposit = 0) => ({ date, valueMinor: rupiah(value), depositsMinor: rupiah(deposit), withdrawalsMinor: 0n });

const run: Run = {
  strategyId: "s", investorId: "i", cancelled: 0,
  days: [day("2024-01-01", 1_000_000, 1_000_000), day("2024-01-15", 1_200_000), day("2024-01-31", 900_000), day("2024-02-01", 1_900_000, 1_000_000), day("2024-02-29", 2_090_000)],
  steps: [
    step("2024-01-01", { rankings: { equity: ["a", "b", "c"] }, orders: [{ instrumentId: "a", violations: [] }, { instrumentId: "b", violations: ["risk", "horizon"] }] }),
    step("2024-02-01", { rankings: { equity: ["b", "a", "c"] }, orders: [{ instrumentId: "a", violations: [] }, { instrumentId: "a", violations: [] }], targetGap: 10, isOverLimit: true, annualCost: 1.5 }),
  ],
  purchases: [{ decidedOn: "2024-01-01", boughtOn: "2024-01-02", instrumentId: "a", assetClass: "equity", grossMinor: rupiah(500_000), feeMinor: rupiah(5_000) }],
};

describe("what a strategy did", () => {
  it("counts more than what it earned", () => {
    const measures = measure(run);
    // An order that breaks two rules is still one order.
    expect(measures).toMatchObject({ months: 2, suitableOrders: 75, monthsOverLimit: 50, targetGap: 10, tradingCost: 0.25, annualCost: 1.5, annualReturn: null });
    // From 1.2 to 0.9 million. The new money is no gain.
    expect(measures.maxDrawdown).toBeCloseTo(25, 6);
    // Of the three pairs only a and b changed places.
    expect(measures.rankStability).toBeCloseTo(66.67, 2);
  });

  it("looks at one period only", () => {
    expect(measure(run, { from: "2024-02-01", to: "2024-02-29" })).toMatchObject({ months: 1, suitableOrders: 100, tradingCost: 0, maxDrawdown: 0, rankStability: null });
    expect(measure(run, { from: "2025-01-01", to: "2025-12-31" })).toMatchObject({ months: 0, suitableOrders: null, monthsOverLimit: null, maxDrawdown: null, tradingCost: null, annualReturn: null });
  });

  it("compares the order of what was there both times", () => {
    expect(countKeptPairs({ equity: ["a", "b", "c"] }, { equity: ["c", "a", "d"] })).toEqual({ kept: 0, total: 1 });
    expect(countKeptPairs({ equity: ["a", "b"] }, { equity: ["a", "b"], bond_fund: ["x", "y"] })).toEqual({ kept: 1, total: 1 });
    expect(countKeptPairs({}, {})).toEqual({ kept: 0, total: 0 });
  });
});

describe("comparing two strategies", () => {
  const base: Measures = { months: 12, suitableOrders: 100, monthsOverLimit: 0, targetGap: 5, maxDrawdown: 10, tradingCost: 0.5, annualCost: 1, rankStability: 90, annualReturn: 8 };

  it("only counts what differs by more than chance, in the right direction", () => {
    expect(compare({ ...base, annualReturn: 8.4, annualCost: 0.95 }, base)).toEqual({ better: [], worse: [] });
    expect(compare({ ...base, annualReturn: 9, maxDrawdown: 12, annualCost: 0.8 }, base)).toEqual({ better: ["annualCost", "annualReturn"], worse: ["maxDrawdown"] });
  });

  it("counts every purchase that does not suit", () => {
    expect(compare({ ...base, suitableOrders: 99.9 }, base)).toEqual({ better: [], worse: ["suitableOrders"] });
  });

  it("does not judge what one of them has not", () => {
    expect(compare({ ...base, rankStability: null }, base)).toEqual({ better: [], worse: [] });
  });
});
