import { describe, expect, it } from "vitest";

import { costOf, largestCostOf } from "./cost.js";
import { findModel } from "./models.js";
import { FAKE_USAGE } from "./testing/index.js";

const sol = findModel("openai", "gpt-5.6-sol")!;
const usage = (changes: Partial<typeof FAKE_USAGE>) => ({ inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0, reasoningTokens: 0, ...changes });

describe("costOf", () => {
  it("is the example from the PRD: 20,000 tokens in and 2,000 out for sixteen cents", () => {
    expect(costOf(sol, usage({ inputTokens: 20_000, outputTokens: 2_000 }), "20000")).toEqual({ usd: "0.16", idr: "3200" });
  });

  it("counts every kind of input once, at its own price", () => {
    expect(costOf(sol, usage({ inputTokens: 1_000_000, cachedInputTokens: 400_000, cacheWriteTokens: 100_000 }), "1")).toMatchObject({ usd: "3.325" });
  });

  it("does not count the thinking a second time", () => {
    expect(costOf(sol, usage({ outputTokens: 1_000, reasoningTokens: 900 }), "1")).toEqual(costOf(sol, usage({ outputTokens: 1_000 }), "1"));
  });

  it("rounds rupiah up, and keeps dollars exact", () => {
    expect(costOf(sol, usage({ inputTokens: 1 }), "18423")).toEqual({ usd: "0.000005", idr: "0.1" });
    expect(costOf(sol, usage({ inputTokens: 1 }), "20000")).toEqual({ usd: "0.000005", idr: "0.1" });
    expect(costOf(sol, usage({ inputTokens: 3 }), "20000.5")).toEqual({ usd: "0.000015", idr: "0.31" });
  });

  it("is nothing for nothing", () => {
    expect(costOf(sol, usage({}), "20000")).toEqual({ usd: "0", idr: "0" });
  });
});

describe("largestCostOf", () => {
  it("is never less than what a request turns out to cost", () => {
    const input = 7_000;
    const largest = largestCostOf(sol, input, "20000");
    expect(largest).toEqual({ usd: "0.34375", idr: "6875" });
    for (const spent of [usage({ inputTokens: input, outputTokens: sol.limits.outputTokens }), usage({ inputTokens: input, cacheWriteTokens: input, outputTokens: sol.limits.outputTokens })]) {
      expect(Number(costOf(sol, spent, "20000").idr)).toBeLessThanOrEqual(Number(largest.idr));
    }
  });
});
