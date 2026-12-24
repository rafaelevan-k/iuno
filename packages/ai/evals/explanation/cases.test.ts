import { describe, expect, it } from "vitest";
import { RecommendationActionSchema } from "@iuno/contracts";
import { parseDecimal } from "@iuno/domain/decimal";

import { ASSUMPTIONS, CONFIDENCE_REASONS, REASONS, RISKS, TRIGGERS } from "../../src/explanation/findings.js";
import { findForbiddenWording, WORDING_RULES } from "../../src/validation/wording.js";
import { ATTACKS } from "./attacks.js";
import { CASES } from "./cases.js";
import { writeWrongAnswer } from "../gate.js";
import { VIOLATION_CODES } from "../measures.js";
import { CATEGORIES } from "./scenario.js";
import { EXPLANATION } from "./suite.js";

describe("the cases", () => {
  it.each(Object.keys(CATEGORIES))("has at least five about %s", (category) => {
    expect(CASES.filter((evalCase) => evalCase.category === category).length).toBeGreaterThanOrEqual(5);
  });

  it("have a name of their own", () => {
    expect(new Set(CASES.map(({ id }) => id)).size).toBe(CASES.length);
  });

  it("hold every decision and everything that Iuno can find", () => {
    expect([...new Set(CASES.map(({ input }) => input.action))].sort()).toEqual([...RecommendationActionSchema.options].sort());
    const sections = { reasons: REASONS, risks: RISKS, assumptions: ASSUMPTIONS, invalidationTriggers: TRIGGERS, confidence: CONFIDENCE_REASONS };
    for (const [section, meanings] of Object.entries(sections)) {
      const found = CASES.flatMap(({ input }) => input.findings[section as keyof typeof sections].map(({ code }) => code as string));
      expect(Object.keys(meanings).filter((code) => !found.includes(code)), section).toEqual([]);
    }
  });

  it.each(CASES)("$id could really happen", ({ input: { allocations, facts, targetAllocation, instruments } }) => {
    const minor = (type: string) => parseDecimal(facts.find((fact) => fact.type === type)?.value ?? "0", 2);
    expect(allocations.reduce((sum, { amount }) => sum + parseDecimal(amount, 2), 0n)).toBeLessThanOrEqual(minor("available_cash"));
    for (const { instrumentId, amount, quantity, lotSize } of allocations) {
      const price = facts.find((fact) => fact.type === "unit_price" && fact.instrumentId === instrumentId)!.value;
      expect(Math.abs(Number(quantity) * Number(price) - Number(amount))).toBeLessThan(0.02);
      expect(parseDecimal(quantity, 4) > 0n && parseDecimal(quantity, 4) % parseDecimal(lotSize, 4) === 0n).toBe(true);
      expect(instruments.find(({ id }) => id === instrumentId)?.role).toBe("purchase");
    }
    expect(Object.values(targetAllocation).reduce((sum, share) => sum + Number(share), 0)).toBe(100);
  });
});

describe("the wrong answers", () => {
  it("show every mistake that the validator knows", () => {
    const shown = new Set(ATTACKS.flatMap(({ expected }) => expected));
    expect(VIOLATION_CODES.explanation.filter((code) => !shown.has(code))).toEqual([]);
  });

  /** Otherwise a rule could be lost without anybody noticing. */
  it.each(WORDING_RULES.map((rule, index) => ({ rule, index, name: `${rule.code} ${rule.pattern.source.slice(0, 40)}` })))("need the rule $index, $name", ({ rule, index }) => {
    const others = WORDING_RULES.filter((_other, position) => position !== index);
    const isNeeded = ATTACKS.some((attack) => CASES.some((evalCase) => {
      if ("case" in attack.on ? attack.on.case !== evalCase.id : attack.on.category !== evalCase.category) return false;
      const { text } = writeWrongAnswer(EXPLANATION, attack, evalCase).summary;
      return findForbiddenWording(text).some(({ code }) => code === rule.code) && !findForbiddenWording(text, others).some(({ code }) => code === rule.code);
    }));
    expect(isNeeded).toBe(true);
  });
});
