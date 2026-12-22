import { assertNonNegative } from "../internal/assertions.js";

/** Months of expenses that the emergency fund should cover by default. */
export const DEFAULT_EMERGENCY_FUND_MONTHS = 3;

export function defaultEmergencyFundTarget(monthlyExpensesMinor: bigint): bigint {
  assertNonNegative(monthlyExpensesMinor, "monthlyExpensesMinor");
  return monthlyExpensesMinor * BigInt(DEFAULT_EMERGENCY_FUND_MONTHS);
}

type MonthlyCashFlow = { monthlyIncomeMinor: bigint; monthlyExpensesMinor: bigint };

/** What is left of the income; negative when the expenses are higher. */
export const monthlySurplus = ({ monthlyIncomeMinor, monthlyExpensesMinor }: MonthlyCashFlow) =>
  monthlyIncomeMinor - monthlyExpensesMinor;

/**
 * Months of expenses that the emergency fund covers, in tenths of a month and
 * rounded down. Null without expenses: any fund would last forever.
 */
export function emergencyFundCoverageTenths(
  emergencyFundMinor: bigint,
  monthlyExpensesMinor: bigint,
): bigint | null {
  assertNonNegative(emergencyFundMinor, "emergencyFundMinor");
  assertNonNegative(monthlyExpensesMinor, "monthlyExpensesMinor");
  return monthlyExpensesMinor === 0n ? null : (emergencyFundMinor * 10n) / monthlyExpensesMinor;
}

/** Whether investing the budget takes more than what is left of the income. */
export function budgetExceedsSurplus(
  baseline: MonthlyCashFlow & { investableBudgetMinor: bigint },
): boolean {
  return baseline.investableBudgetMinor > 0n
    && baseline.investableBudgetMinor > monthlySurplus(baseline);
}
