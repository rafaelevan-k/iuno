import { findPolicyProblems, RECOMMENDATION_POLICY_V1 as V1, SCORE_COMPONENTS } from "@iuno/domain/scoring";
import { describe, expect, it } from "vitest";
import { DEFAULTS } from "./backtest.js";
import { listVariants, shiftWeight } from "./weights.js";

const total = (weights: typeof V1.weights) => SCORE_COMPONENTS.reduce((sum, component) => sum + weights[component], 0);

describe("other weights", () => {
  it("still add up to 100, in whole points", () => {
    for (const component of SCORE_COMPONENTS) {
      for (const points of [-10, -7, -1, 3, 10]) {
        const { weights } = shiftWeight(V1, component, points);
        expect(weights[component]).toBe(V1.weights[component] + points);
        expect(total(weights)).toBe(100);
        expect(Object.values(weights).every(Number.isInteger)).toBe(true);
      }
    }
  });

  it("change nothing else and have a name of their own", () => {
    const shifted = shiftWeight(V1, "costEfficiency", 10);
    expect(shifted).toEqual({ ...V1, version: "policy-v1-costEfficiency+10", weights: shifted.weights });
    expect(V1.weights.costEfficiency).toBe(10);
  });

  it("cannot be below zero", () => {
    expect(() => shiftWeight(V1, "costEfficiency", -11)).toThrow(RangeError);
    expect(listVariants(V1, [-20]).refused.find(({ component }) => component === "costEfficiency")!.problems).toEqual(["a weight below zero"]);
  });

  it("are only tried when they would be allowed as a policy", () => {
    const { variants, refused } = listVariants(V1, DEFAULTS.weightSteps);
    expect(variants.length + refused.length).toBe(SCORE_COMPONENTS.length * DEFAULTS.weightSteps.length);
    expect(variants.flatMap(({ policy }) => findPolicyProblems(policy))).toEqual([]);
    // More weight on quality lets past returns decide too much.
    expect(refused.map(({ component, points }) => `${component} ${points}`)).toContain("quality 10");
    // Every component is tried in at least one direction.
    expect(new Set(variants.map(({ component }) => component))).toEqual(new Set(SCORE_COMPONENTS));
  });
});
