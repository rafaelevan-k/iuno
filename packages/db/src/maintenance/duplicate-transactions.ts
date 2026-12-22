import { asc, eq, isNull } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { instruments, transactions } from "../schema/core.js";

export type DuplicateCandidate = {
  id: string;
  userId: string;
  type: string;
  instrumentName: string | null;
  assetClass: string | null;
  quantity: string | null;
  grossAmount: string;
  occurredAt: Date;
  createdAt: Date;
};

/**
 * Groups entries that describe the same event. Instruments are compared by
 * name and asset class because the manual form creates a new instrument record
 * on every submission, so a retried entry has a different instrument id.
 */
export function groupSuspectedDuplicates(
  entries: readonly DuplicateCandidate[],
): DuplicateCandidate[][] {
  const groups = new Map<string, DuplicateCandidate[]>();
  for (const entry of entries) {
    const key = JSON.stringify([
      entry.userId,
      entry.type,
      entry.instrumentName?.trim().toLowerCase() ?? null,
      entry.assetClass,
      entry.quantity,
      entry.grossAmount,
      entry.occurredAt.getTime(),
    ]);
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

/** Reads active ledger entries inside a read-only database transaction. */
export async function listActiveTransactionsForReview(
  db: IunoDatabase,
): Promise<DuplicateCandidate[]> {
  return db.transaction(
    (tx) =>
      tx
        .select({
          id: transactions.id,
          userId: transactions.userId,
          type: transactions.type,
          instrumentName: instruments.name,
          assetClass: instruments.assetClass,
          quantity: transactions.quantity,
          grossAmount: transactions.grossAmount,
          occurredAt: transactions.occurredAt,
          createdAt: transactions.createdAt,
        })
        .from(transactions)
        .leftJoin(instruments, eq(transactions.instrumentId, instruments.id))
        .where(isNull(transactions.voidedAt))
        .orderBy(asc(transactions.createdAt)),
    { accessMode: "read only" },
  );
}
