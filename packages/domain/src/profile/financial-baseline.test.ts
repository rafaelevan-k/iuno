import { describe, expect, it } from "vitest";

import {
  budgetExceedsSurplus,
  defaultEmergencyFundTarget,
  emergencyFundCoverageTenths,
  monthlySurplus,
} from "./financial-baseline.js";

describe("financial baseline", () => {
  it("covers three months of expenses by default", () => {
    expect(defaultEmergencyFundTarget(150_000_050n)).toBe(450_000_150n);
    expect(defaultEmergencyFundTarget(0n)).toBe(0n);
    expect(() => defaultEmergencyFundTarget(-1n)).toThrow(RangeError);
  });

  it("keeps the sign of a shortfall", () => {
    expect(monthlySurplus({ monthlyIncomeMinor: 500n, monthlyExpensesMinor: 300n })).toBe(200n);
    expect(monthlySurplus({ monthlyIncomeMinor: 300n, monthlyExpensesMinor: 500n })).toBe(-200n);
  });

  it.each([
    ["rounds down", 299n, 100n, 29n],
    ["covers nothing without a fund", 0n, 100n, 0n],
    ["has no answer without expenses", 100n, 0n, null],
  ])("%s when counting the months that the fund covers", (_name, fund, expenses, tenths) => {
    expect(emergencyFundCoverageTenths(fund, expenses)).toBe(tenths);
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
