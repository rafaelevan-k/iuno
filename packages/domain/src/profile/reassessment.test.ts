import { describe, expect, it } from "vitest";

import { findReassessmentReasons, hasMaterialChange, type FinancialSituation } from "./reassessment.js";

const before: FinancialSituation = {
  monthlyIncomeMinor: 1_000n,
  monthlyExpensesMinor: 800n,
  totalDebtMinor: 0n,
  emergencyFundMinor: 2_000n,
};

describe("hasMaterialChange", () => {
  it.each<[string, Partial<FinancialSituation>, boolean]>([
    ["nothing", {}, false],
    ["24.9% less income", { monthlyIncomeMinor: 751n }, false],
    ["25% less income", { monthlyIncomeMinor: 750n }, true],
    ["25% more income", { monthlyIncomeMinor: 1_250n }, true],
    ["just under 25% more expenses", { monthlyExpensesMinor: 999n }, false],
    ["25% more expenses", { monthlyExpensesMinor: 1_000n }, true],
    ["new debt below three months of income", { totalDebtMinor: 2_999n }, false],
    ["new debt of three months of income", { totalDebtMinor: 3_000n }, true],
    ["a quarter of the emergency fund spent", { emergencyFundMinor: 1_500n }, true],
    ["slightly less of the emergency fund spent", { emergencyFundMinor: 1_501n }, false],
    ["a far larger emergency fund", { emergencyFundMinor: 90_000n }, false],
  ])("judges %s", (_name, change, expected) => {
    expect(hasMaterialChange(before, { ...before, ...change })).toBe(expected);
  });

  it("counts any amount that starts from zero", () => {
    const nothing = { monthlyIncomeMinor: 0n, monthlyExpensesMinor: 0n, totalDebtMinor: 0n, emergencyFundMinor: 0n };
    expect(hasMaterialChange(nothing, nothing)).toBe(false);
    for (const field of ["monthlyIncomeMinor", "monthlyExpensesMinor", "totalDebtMinor"]) {
      expect(hasMaterialChange(nothing, { ...nothing, [field]: 1n })).toBe(true);
    }
  });
});

describe("findReassessmentReasons", () => {
  const assessedAt = new Date("2026-12-22T03:00:00.000Z");

  it.each([
    ["2027-12-22T03:00:00.000Z", []],
    ["2027-12-22T03:00:00.001Z", ["OLDER_THAN_12_MONTHS"]],
  ])("expires twelve months later: %s", (now, reasons) => {
    expect(findReassessmentReasons({ assessedAt, now: new Date(now) })).toEqual(reasons);
  });

  it("reports every reason", () => {
    expect(findReassessmentReasons({
      assessedAt,
      now: new Date("2028-01-01T00:00:00.000Z"),
      situation: { before, after: { ...before, monthlyIncomeMinor: 0n } },
    })).toEqual(["OLDER_THAN_12_MONTHS", "BASELINE_CHANGED"]);
  });
});
