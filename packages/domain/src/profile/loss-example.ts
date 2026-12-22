import { assertNonNegative } from "../internal/assertions.js";

const MONTHS_PER_YEAR = 12n;
/** Rp1.000.000, for someone who has no investment budget yet. */
const FALLBACK_INVESTED_MINOR = 100_000_000n;

/**
 * An amount to show losses on: what the budget adds up to in a year. A
 * percentage alone says little about what it would feel like to lose it.
 */
export function lossExampleAmount(monthlyBudgetMinor: bigint | null): {
  investedMinor: bigint;
  isOwnBudget: boolean;
} {
  if (monthlyBudgetMinor === null || monthlyBudgetMinor === 0n) {
    return { investedMinor: FALLBACK_INVESTED_MINOR, isOwnBudget: false };
  }
  assertNonNegative(monthlyBudgetMinor, "monthlyBudgetMinor");
  return { investedMinor: monthlyBudgetMinor * MONTHS_PER_YEAR, isOwnBudget: true };
}

/** What is lost and what is left; together exactly the amount. */
export function splitLoss(investedMinor: bigint, lossPercent: number): {
  lostMinor: bigint;
  leftMinor: bigint;
} {
  assertNonNegative(investedMinor, "investedMinor");
  if (!Number.isInteger(lossPercent) || lossPercent < 0 || lossPercent > 100) {
    throw new RangeError("lossPercent must be an integer from 0 to 100");
  }
  const lostMinor = (investedMinor * BigInt(lossPercent)) / 100n;
  return { lostMinor, leftMinor: investedMinor - lostMinor };
}
