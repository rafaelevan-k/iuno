import { describe, expect, it } from "vitest";

import { budgetExceedsSurplus, defaultEmergencyFundTarget } from "./financial-baseline.js";

describe("financial baseline", () => {
  it("covers three months of expenses by default", () => {
    expect(defaultEmergencyFundTarget(150_000_050n)).toBe(450_000_150n);
    expect(defaultEmergencyFundTarget(0n)).toBe(0n);
    expect(() => defaultEmergencyFundTarget(-1n)).toThrow(RangeError);
  });

  it.each([
    ["all of the surplus", 500n, 300n, 200n, false],
    ["one minor unit more", 500n, 300n, 201n, true],
    ["anything while expenses exceed the income", 300n, 500n, 1n, true],
    ["nothing while expenses exceed the income", 300n, 500n, 0n, false],
  ])("judges a budget of %s", (_name, monthlyIncomeMinor, monthlyExpensesMinor, investableBudgetMinor, exceeds) => {
    expect(budgetExceedsSurplus({ monthlyIncomeMinor, monthlyExpensesMinor, investableBudgetMinor })).toBe(exceeds);
  });
});
