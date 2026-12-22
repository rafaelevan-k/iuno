export type CashShortfall = {
  /** A deposit of this much on or before `since` would cover everything. */
  missingMinor: bigint;
  /** First day that ended below zero. */
  since: string;
};

/**
 * Nobody can spend cash that was never there, so a balance below zero means a
 * deposit is missing. It also counts when later income hides the gap. Only the
 * end of each day is compared, because the order within a day is often unknown.
 */
export function findCashShortfall(changes: Iterable<{
  /** Calendar date, such as 2026-12-31. */
  date: string;
  cashMinor: bigint;
}>): CashShortfall | null {
  const byDate = new Map<string, bigint>();
  for (const { date, cashMinor } of changes) {
    byDate.set(date, (byDate.get(date) ?? 0n) + cashMinor);
  }

  let balance = 0n;
  let missingMinor = 0n;
  let since: string | undefined;
  for (const [date, cashMinor] of [...byDate].sort(([left], [right]) => left < right ? -1 : 1)) {
    balance += cashMinor;
    if (balance < -missingMinor) {
      missingMinor = -balance;
      since ??= date;
    }
  }
  return since === undefined ? null : { missingMinor, since };
}
