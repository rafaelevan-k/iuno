import { describe, expect, it } from "vitest";

import { assessPrices, DEFAULT_PRICE_MAX_AGE_DAYS, describePriceQuality, type DatedPrice } from "./index.js";

const at = (date: string, unitPrice: string): DatedPrice => ({ date, unitPrice });
const warningsOf = (assetClass: string, known: DatedPrice[], ...candidates: DatedPrice[]) =>
  [...assessPrices(assetClass, known, candidates.map((candidate, key) => ({ ...candidate, key })))].sort(([a], [b]) => a - b).map(([, { warnings }]) => warnings.join());

describe("price assessment", () => {
  it("has nothing to compare a first price with", () => {
    expect(assessPrices("equity", [], [{ key: 7, ...at("2026-12-21", "9999999") }]).get(7)).toEqual({ warnings: [], comparedWith: null, changeBps: null });
  });

  it("allows the largest normal change and flags anything beyond it", () => {
    const known = [at("2026-12-17", "1000")];
    expect(warningsOf("equity", known, at("2026-12-18", "1350"))).toEqual([""]);
    expect(warningsOf("equity", known, at("2026-12-18", "1350.2"))).toEqual(["unusual_change"]);
    expect(warningsOf("equity", known, at("2026-12-18", "649"))).toEqual(["unusual_change"]);
    expect(warningsOf("money_market_fund", known, at("2026-12-18", "1020"))).toEqual([""]);
    expect(warningsOf("money_market_fund", known, at("2026-12-18", "1021"))).toEqual(["unusual_change"]);
  });

  it("allows more change over a longer time", () => {
    expect(warningsOf("money_market_fund", [at("2026-10-01", "1000")], at("2026-12-18", "1055"))).toEqual([""]);
    expect(warningsOf("money_market_fund", [at("2026-12-01", "1000")], at("2026-12-18", "1055"))).toEqual(["unusual_change"]);
  });

  it("does not blame the prices after a typing error", () => {
    expect(warningsOf("bond_fund", [at("2026-12-14", "1500")], at("2026-12-17", "1502"), at("2026-12-15", "15010"), at("2026-12-16", "1501"))).toEqual(["", "unusual_change", ""]);
  });

  it("compares a correction with other days, not with the value it replaces", () => {
    expect(warningsOf("bond_fund", [at("2026-12-14", "1500"), at("2026-12-15", "15010")], at("2026-12-15", "1501"))).toEqual([""]);
    expect(warningsOf("bond_fund", [at("2026-12-15", "15010")], at("2026-12-15", "1501"))).toEqual([""]);
    // A price from before the history is compared with the first one after it.
    expect(warningsOf("bond_fund", [at("2026-12-15", "1500")], at("2026-12-10", "150"))).toEqual(["unusual_change"]);
  });

  it("knows that shares do not trade at the weekend", () => {
    expect(warningsOf("equity", [], at("2026-12-19", "1000"), at("2026-12-20", "1000"), at("2026-12-21", "1000"))).toEqual(["weekend", "weekend", ""]);
    expect(warningsOf("money_market_fund", [], at("2026-12-20", "1000"))).toEqual([""]);
  });
});

describe("price freshness", () => {
  const asOf = new Date("2026-12-14T17:00:00.000Z");
  const quality = (assetClass: string, now: string, qualityStatus = "valid", maxAge = DEFAULT_PRICE_MAX_AGE_DAYS) =>
    describePriceQuality({ assetClass, asOf, qualityStatus }, new Date(now), maxAge);

  it("counts whole days after the day that the price is for", () => {
    expect(quality("equity", "2026-12-20T17:00:00.000Z")).toBe("valid");
    expect(quality("equity", "2026-12-20T17:00:00.001Z")).toBe("stale");
    expect(quality("corporate_bond", "2026-12-20T17:00:00.001Z")).toBe("valid");
    expect(quality("corporate_bond", "2026-12-20T17:00:00.001Z", "valid", { ...DEFAULT_PRICE_MAX_AGE_DAYS, corporate_bond: 2 })).toBe("stale");
  });

  it("mentions age before an unusual value", () => {
    expect(quality("equity", "2026-12-16T00:00:00.000Z", "warning")).toBe("warning");
    expect(quality("equity", "2027-01-16T00:00:00.000Z", "warning")).toBe("stale");
  });
});
