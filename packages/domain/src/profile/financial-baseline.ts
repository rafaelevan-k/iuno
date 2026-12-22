import { assertNonNegative } from "../internal/assertions.js";

/** Months of expenses that the emergency fund should cover by default. */
export const DEFAULT_EMERGENCY_FUND_MONTHS = 3;

export function defaultEmergencyFundTarget(monthlyExpensesMinor: bigint): bigint {
  assertNonNegative(monthlyExpensesMinor, "monthlyExpensesMinor");
  return monthlyExpensesMinor * BigInt(DEFAULT_EMERGENCY_FUND_MONTHS);
}

/** Whether investing the budget takes more than what is left of the income. */
export function budgetExceedsSurplus(baseline: {
  monthlyIncomeMinor: bigint;
  monthlyExpensesMinor: bigint;
  investableBudgetMinor: bigint;
}): boolean {
  const surplus = baseline.monthlyIncomeMinor - baseline.monthlyExpensesMinor;
  return baseline.investableBudgetMinor > 0n && baseline.investableBudgetMinor > surplus;
}
