import { describe, expect, it } from "vitest";

import { lossExampleAmount, splitLoss } from "./loss-example.js";

describe("loss example", () => {
  it("uses a year of the own budget", () => {
    expect(lossExampleAmount(20_000_000n)).toEqual({ investedMinor: 240_000_000n, isOwnBudget: true });
  });

  it.each([null, 0n])("falls back to Rp1.000.000 for a budget of %s", (budget) => {
    expect(lossExampleAmount(budget)).toEqual({ investedMinor: 100_000_000n, isOwnBudget: false });
  });

  it.each([
    [240_000_000n, 20, 48_000_000n, 192_000_000n],
    [99n, 2, 1n, 98n],
    [100n, 0, 0n, 100n],
    [100n, 100, 100n, 0n],
  ])("splits a loss on %s of %s percent", (invested, percent, lostMinor, leftMinor) => {
    expect(splitLoss(invested, percent)).toEqual({ lostMinor, leftMinor });
  });

  it("rejects what cannot be a loss", () => {
    expect(() => lossExampleAmount(-1n)).toThrow(RangeError);
    expect(() => splitLoss(-1n, 10)).toThrow(RangeError);
    for (const percent of [-1, 101, 2.5]) expect(() => splitLoss(100n, percent)).toThrow(RangeError);
  });
});
