import { describe, expect, it } from "vitest";

import { assessComparison, type ComparedInstrument } from "./index.js";

const TODAY = "2026-12-24";
const fund = (id: string, changes: Partial<ComparedInstrument> = {}): ComparedInstrument =>
  ({ id, assetClass: "bond_fund", category: "Pendapatan tetap", benchmark: "IBPA", horizonMonthsMinimum: 24, maturityDate: null, latestPriceOn: "2026-12-23", ...changes });
const bond = (id: string, maturityDate: string | null, changes: Partial<ComparedInstrument> = {}) =>
  fund(id, { assetClass: "government_bond", category: null, benchmark: null, horizonMonthsMinimum: null, maturityDate, ...changes });
const issues = (...instruments: ComparedInstrument[]) => assessComparison(instruments, TODAY).issues;

describe("assessComparison", () => {
  it("has nothing to say about instruments that suit each other", () => {
    expect(assessComparison([fund("a"), fund("b", { category: " pendapatan  TETAP " })], TODAY)).toEqual({ comparable: true, pricesThrough: "2026-12-23", issues: [] });
  });

  it("refuses to compare different asset classes, and government with corporate bonds", () => {
    const refused = { comparable: false, pricesThrough: null, issues: [{ code: "asset_class" }] };
    expect(assessComparison([fund("a"), fund("b"), fund("c", { assetClass: "equity_fund" })], TODAY)).toEqual(refused);
    expect(assessComparison([bond("a", "2030-01-01"), bond("b", "2030-01-01", { assetClass: "corporate_bond" })], TODAY)).toEqual(refused);
  });

  it("needs two instruments", () => {
    expect(assessComparison([fund("a")], TODAY).comparable).toBe(false);
    expect(assessComparison([], TODAY).comparable).toBe(false);
  });

  it("warns about another category or benchmark", () => {
    expect(issues(fund("a"), fund("b", { category: "Terproteksi", benchmark: "ICBI" }))).toEqual([{ code: "category" }, { code: "benchmark" }]);
  });

  it.each([
    [24, 36, false],
    [24, 48, false],
    [24, 49, true],
    [1, 13, false],
    [1, 14, true],
    [0, 12, false],
  ])("compares a horizon of %i with one of %i months: warning %s", (one, other, warned) => {
    expect(issues(fund("a", { horizonMonthsMinimum: other }), fund("b", { horizonMonthsMinimum: one })))
      .toEqual(warned ? [{ code: "horizon", shortestMonths: one, longestMonths: other }] : []);
  });

  it("takes the time to maturity as the horizon of a bond", () => {
    expect(issues(bond("a", "2028-12-24"), bond("b", "2030-12-24"))).toEqual([]);
    expect(issues(bond("a", "2028-12-24"), bond("b", "2036-12-24"))).toEqual([{ code: "horizon", shortestMonths: 24, longestMonths: 120 }]);
  });

  it("names what cannot be checked", () => {
    expect(issues(fund("a", { category: null }), fund("b", { benchmark: null, horizonMonthsMinimum: null }), fund("c", { category: null }))).toEqual([
      { code: "unknown", fact: "category", instrumentIds: ["a", "c"] },
      { code: "unknown", fact: "benchmark", instrumentIds: ["b"] },
      { code: "unknown", fact: "horizonMonthsMinimum", instrumentIds: ["b"] },
    ]);
    expect(issues(bond("a", null), bond("b", "2030-01-01"))).toEqual([{ code: "unknown", fact: "maturityDate", instrumentIds: ["a"] }]);
    // Every money market fund is the same category.
    expect(issues(fund("a", { assetClass: "money_market_fund", category: null, benchmark: null }), fund("b", { assetClass: "money_market_fund" }))).toEqual([]);
  });

  it("ends at the last day that all of them have in common", () => {
    expect(assessComparison([fund("a"), fund("b", { latestPriceOn: "2026-11-30" }), fund("c", { latestPriceOn: null })], TODAY))
      .toMatchObject({ comparable: true, pricesThrough: "2026-11-30", issues: [{ code: "price_dates", instrumentIds: ["b"] }] });
    expect(assessComparison([fund("a", { latestPriceOn: null }), fund("b", { latestPriceOn: null })], TODAY)).toMatchObject({ comparable: true, pricesThrough: null, issues: [] });
  });
});
