import { describe, expect, it } from "vitest";

import { assessPrices } from "./assess.js";

describe("prices around a corporate action", () => {
  const split = [{ instrumentId: "share", effectiveAt: "2026-08-05T00:00:00+07:00", unitsBefore: 1n, unitsAfter: 5n, fractionRule: "keep" as const }];
  const known = [{ date: "2026-08-04", unitPrice: "5000" }];
  const judge = (date: string, unitPrice: string, actions = split, history = known) =>
    assessPrices("equity", history, [{ key: 1, date, unitPrice }], actions).get(1);

  it("flags the drop of a split that nobody recorded", () => {
    expect(judge("2026-08-05", "1010", [])).toEqual({ warnings: ["unusual_change"], comparedWith: { date: "2026-08-04", unitPrice: "5000" }, changeBps: -7_980 });
  });

  it("compares in the same units once the split is recorded", () => {
    expect(judge("2026-08-05", "1010")).toEqual({ warnings: [], comparedWith: { date: "2026-08-04", unitPrice: "1000" }, changeBps: 100 });
    expect(judge("2026-08-05", "5050")?.warnings).toEqual(["unusual_change"]);
  });

  it("also compares an older price with one from after the split", () => {
    expect(judge("2026-08-04", "5000", split, [{ date: "2026-08-06", unitPrice: "1000" }])).toMatchObject({ warnings: [], changeBps: 0 });
  });
});
