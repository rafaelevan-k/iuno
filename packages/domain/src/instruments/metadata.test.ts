import { describe, expect, it } from "vitest";

import { factApplies, findMissingFacts, type InstrumentFacts } from "./metadata.js";

const nothing: InstrumentFacts = {
  minimumOrder: null, lotSize: null, fees: null, riskLevel: null, horizonMonthsMinimum: null, liquidity: null,
  category: null, benchmark: null, couponRate: null, couponsPerYear: null, faceValue: null, maturityDate: null, rating: null,
};
const common = { ...nothing, minimumOrder: "0", lotSize: "1", fees: {}, riskLevel: 1, horizonMonthsMinimum: 0, liquidity: {} };

describe("missing instrument facts", () => {
  it("counts zero as known", () => {
    expect(findMissingFacts("money_market_fund", common)).toEqual([]);
    expect(findMissingFacts("money_market_fund", { ...common, minimumOrder: null })).toEqual(["minimumOrder"]);
  });

  it.each([
    ["equity_fund", ["benchmark"]],
    ["bond_fund", ["benchmark"]],
    ["equity", ["category"]],
    ["government_bond", ["couponRate", "couponsPerYear", "faceValue", "maturityDate"]],
    ["corporate_bond", ["couponRate", "couponsPerYear", "faceValue", "maturityDate", "rating"]],
  ] as const)("asks more of %s", (assetClass, expected) => {
    expect(findMissingFacts(assetClass, common)).toEqual(expected);
    expect(findMissingFacts(assetClass, nothing)).toHaveLength(6 + expected.length);
  });

  it("keeps bond facts to bonds", () => {
    expect(factApplies("couponRate", "equity")).toBe(false);
    expect(factApplies("faceValue", "bond_fund")).toBe(false);
    expect(factApplies("couponRate", "government_bond")).toBe(true);
    expect(factApplies("category", "equity")).toBe(true);
  });
});
