import { assertNonNegative } from "../internal/assertions.js";

export type CashDay = Readonly<{
  /** Calendar date, such as 2026-12-31. */
  date: string;
  /** At the end of the day; below zero when a deposit was not recorded. */
  balanceMinor: bigint;
  depositsMinor: bigint;
  withdrawalsMinor: bigint;
}>;

export type CoveredCashDay = CashDay & Readonly<{
  /** The part of the balance that no recorded deposit explains. */
  assumedMinor: bigint;
}>;

/**
 * Cash that was spent must have come from somewhere, so a balance below zero is
 * treated as a deposit that nobody recorded, made on the day it was needed.
 * Without this, buying shares with money that is missing from the ledger would
 * look like a portfolio without value. A deposit that is recorded later pays
 * back the assumed one first, so the same money does not count twice.
 */
export function assumeMissingDeposits(days: Iterable<CashDay>): CoveredCashDay[] {
  let assumedMinor = 0n;
  return [...days].map((day) => {
    assertNonNegative(day.depositsMinor, "depositsMinor");
    assertNonNegative(day.withdrawalsMinor, "withdrawalsMinor");
    const paidBack = assumedMinor > day.depositsMinor ? assumedMinor - day.depositsMinor : 0n;
    const needed = -day.balanceMinor > paidBack ? -day.balanceMinor : paidBack;
    const covered = {
      ...day,
      balanceMinor: day.balanceMinor + needed,
      depositsMinor: day.depositsMinor + needed - assumedMinor,
      assumedMinor: needed,
    };
    assumedMinor = needed;
    return covered;
  });
}
