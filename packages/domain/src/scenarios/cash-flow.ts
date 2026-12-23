import { evaluateCashBufferGate, type CashGateResult } from "../gates/index.js";
import { assertNonNegative } from "../internal/assertions.js";
import { emergencyFundCoverageTenths } from "../profile/financial-baseline.js";
import type { ScenarioParameters } from "./assumptions.js";

export type ScenarioProfile = Readonly<{
  monthlyIncomeMinor: bigint;
  monthlyExpensesMinor: bigint;
  /** What is invested each month. */
  investableBudgetMinor: bigint;
  emergencyFundCurrentMinor: bigint;
  emergencyFundTargetMinor: bigint;
  requiredCashBufferMinor: bigint;
}>;

export type CashFlow = {
  monthlyIncomeMinor: bigint;
  /** What can still be invested each month while the income is lower. */
  monthlyContributionMinor: bigint;
  /** Taken from the emergency fund each month. */
  monthlyShortageMinor: bigint;
  emergencyFundMinor: bigint;
  /** In tenths of a month of expenses; null without expenses. */
  coverageTenths: bigint | null;
  /** Full months until the emergency fund is empty; null when it lasts. */
  emptyAfterMonths: number | null;
  /** What the emergency fund could not pay. */
  unpaidMinor: bigint;
  /** What could be bought with one month of contributions. */
  gate: CashGateResult;
};

const smaller = (left: bigint, right: bigint) => left < right ? left : right;
const above = (left: bigint, right: bigint) => left > right ? left - right : 0n;
const shareOf = (amount: bigint, bps: number) => (amount * BigInt(bps)) / 10_000n;

/**
 * Lost income is first covered by what was left over each month, then by
 * investing less, and only then by the emergency fund.
 */
export function describeCashFlow(profile: ScenarioProfile, { incomeDropBps, incomeDropMonths, contributionChangeBps }: Pick<ScenarioParameters, "incomeDropBps" | "incomeDropMonths" | "contributionChangeBps">): CashFlow & { laterContributionMinor: bigint } {
  for (const [field, value] of Object.entries(profile)) assertNonNegative(value, field);
  const { monthlyIncomeMinor, monthlyExpensesMinor, emergencyFundCurrentMinor, emergencyFundTargetMinor, requiredCashBufferMinor } = profile;
  const laterContributionMinor = shareOf(profile.investableBudgetMinor, 10_000 + contributionChangeBps);
  const lostMinor = shareOf(monthlyIncomeMinor, incomeDropBps);
  const spareMinor = above(monthlyIncomeMinor, monthlyExpensesMinor + laterContributionMinor);
  const uncoveredMinor = above(lostMinor, spareMinor);
  const investedLessMinor = smaller(uncoveredMinor, laterContributionMinor);
  const monthlyShortageMinor = uncoveredMinor - investedLessMinor;
  const neededMinor = monthlyShortageMinor * BigInt(incomeDropMonths);
  const emergencyFundMinor = above(emergencyFundCurrentMinor, neededMinor);
  const unpaidMinor = above(neededMinor, emergencyFundCurrentMinor);
  const monthlyContributionMinor = laterContributionMinor - investedLessMinor;

  return {
    monthlyIncomeMinor: monthlyIncomeMinor - lostMinor,
    monthlyContributionMinor,
    laterContributionMinor,
    monthlyShortageMinor,
    emergencyFundMinor,
    coverageTenths: emergencyFundCoverageTenths(emergencyFundMinor, monthlyExpensesMinor),
    emptyAfterMonths: unpaidMinor > 0n ? Number(emergencyFundCurrentMinor / monthlyShortageMinor) : null,
    unpaidMinor,
    gate: evaluateCashBufferGate({
      periodBudgetMinor: monthlyContributionMinor, confirmedFreeCashMinor: monthlyContributionMinor, upcomingNeedMinor: 0n, committedPurchasesMinor: 0n, requiredCashBufferMinor,
      monthlyExpensesMinor, emergencyFundCurrentMinor: emergencyFundMinor, emergencyFundTargetMinor,
    }),
  };
}
