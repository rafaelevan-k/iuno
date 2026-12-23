import { describe, expect, it } from "vitest";

import { calculateOrderFee, calculateSmallestPurchase, type PurchaseTerms } from "./purchase.js";

const FREE = { percent: "0", fixed: "0", minimum: "0" };

describe("calculateOrderFee", () => {
  it.each([
    ["a share of the amount", { percent: "0.15", fixed: "0", minimum: "0" }, 1_000_000n, 1_500n],
    ["a fixed part on top of it", { percent: "0.15", fixed: "25", minimum: "0" }, 1_000_000n, 4_000n],
    ["the minimum when that is more", { percent: "0.15", fixed: "0", minimum: "50" }, 1_000_000n, 5_000n],
    ["nothing", FREE, 1_000_000n, 0n],
    ["a part of a cent as a whole one", { percent: "0.0001", fixed: "0", minimum: "0" }, 1n, 1n],
  ] as const)("charges %s", (_name, fee, gross, expected) => {
    expect(calculateOrderFee(fee, gross)).toBe(expected);
  });

  it("rejects a negative amount", () => {
    expect(() => calculateOrderFee(FREE, -1n)).toThrow(/non-negative/u);
  });
});

describe("calculateSmallestPurchase", () => {
  const terms = (changes: Partial<PurchaseTerms>): PurchaseTerms => ({ assetClass: "equity", minimumOrder: "0", lotSize: "100", faceValue: null, buyFee: FREE, ...changes });
  const gross = (changes: Partial<PurchaseTerms>, price: string) => calculateSmallestPurchase(terms(changes), price).grossMinor;

  it("is one lot of a share", () => {
    expect(gross({}, "4250")).toBe(42_500_000n);
  });

  it("adds whole lots until the minimum is reached", () => {
    expect(gross({ minimumOrder: "500000" }, "4250")).toBe(85_000_000n);
    expect(gross({ minimumOrder: "425000" }, "4250")).toBe(42_500_000n);
  });

  it("is the minimum amount of a fund, whatever its price", () => {
    expect(gross({ assetClass: "money_market_fund", minimumOrder: "10000", lotSize: "0.0001" }, "1523.4567")).toBe(1_000_000n);
    expect(gross({ assetClass: "equity_fund", minimumOrder: "1000", lotSize: "1" }, "1523.4567")).toBe(152_346n);
  });

  it("counts the minimum of a bond in principal, and pays the price", () => {
    const bond = { assetClass: "government_bond", minimumOrder: "1000000", lotSize: "1", faceValue: "1000000" } as const;
    expect(gross(bond, "985000")).toBe(98_500_000n);
    expect(gross(bond, "1015000")).toBe(101_500_000n);
    expect(gross({ ...bond, minimumOrder: "1500000" }, "985000")).toBe(197_000_000n);
    expect(gross({ ...bond, faceValue: null }, "985000")).toBe(197_000_000n);
  });

  it("adds the fee", () => {
    expect(calculateSmallestPurchase(terms({ buyFee: { percent: "0.15", fixed: "0", minimum: "0" } }), "4250")).toEqual({ grossMinor: 42_500_000n, feeMinor: 63_750n, totalMinor: 42_563_750n });
  });

  it("cannot work with a price or a lot of nothing", () => {
    expect(() => gross({}, "0")).toThrow(/unitPrice/u);
    expect(() => gross({ lotSize: "0" }, "1")).toThrow(/lotSize/u);
    expect(() => gross({ assetClass: "corporate_bond", faceValue: "0" }, "1")).toThrow(/faceValue/u);
  });
});
