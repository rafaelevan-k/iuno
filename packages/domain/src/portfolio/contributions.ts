import { assertNonNegative } from "../internal/assertions.js";

export type MonthlyContributions = {
  /** The oldest first, the current month last; a month without a deposit is there too. */
  months: { month: string; depositsMinor: bigint }[];
  /** Month of the very first deposit. Null without one. */
  firstMonth: string | null;
  /** Months in a row with a deposit, up to this month, or up to the last one while this month has none yet. */
  streak: number;
};

const monthOf = (date: string) => date.slice(0, 7);

function monthBefore(month: string, count: number): string {
  const [year = 0, number = 0] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 - count, 1)).toISOString().slice(0, 7);
}

/**
 * Adds up deposits per calendar month. Only deposits count: a purchase uses
 * money that was put in earlier, and a withdrawal does not undo the habit.
 */
export function summarizeContributions({ deposits, today, shownMonths }: {
  /** Dates such as 2026-12-31, in the same time zone as `today`. None is later than today. */
  deposits: Iterable<{ date: string; amountMinor: bigint }>;
  today: string;
  shownMonths: number;
}): MonthlyContributions {
  const totals = new Map<string, bigint>();
  for (const { date, amountMinor } of deposits) {
    assertNonNegative(amountMinor, "amountMinor");
    if (amountMinor > 0n) totals.set(monthOf(date), (totals.get(monthOf(date)) ?? 0n) + amountMinor);
  }

  const current = monthOf(today);
  // This month is not over, so it cannot break the row yet.
  const newest = totals.has(current) ? 0 : 1;
  let streak = 0;
  while (totals.has(monthBefore(current, newest + streak))) streak += 1;

  return {
    months: Array.from({ length: shownMonths }, (_, index) => {
      const month = monthBefore(current, shownMonths - 1 - index);
      return { month, depositsMinor: totals.get(month) ?? 0n };
    }),
    firstMonth: [...totals.keys()].sort()[0] ?? null,
    streak,
  };
}
