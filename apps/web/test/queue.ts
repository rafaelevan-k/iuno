import type { CreatePortfolioTransaction, SyncOperationResult, WriteJournalEntry } from "@iuno/contracts";
import { planChange, type Change } from "@/lib/offline/chain";
import { settleOperations, writeOperation } from "@/lib/offline/queue";
import { claim, forgetEverything } from "@/lib/offline/store";

/** The account of `authHandlers`. */
export const ACCOUNT = "8859f13a-4be4-4260-baae-d45f1b1ec37e";

/** A device on which this account signed in, and nothing else happened. Needs `fake-indexeddb/auto`. */
export async function prepareDevice() {
  await forgetEverything();
  await claim(ACCOUNT);
}

export const depositOf = (grossAmount: string, overrides: Partial<CreatePortfolioTransaction> = {}): CreatePortfolioTransaction =>
  ({ type: "cash_deposit", currency: "IDR", grossAmount, feeAmount: "0", taxAmount: "0", occurredAt: "2026-12-24T03:00:00.000Z", ...overrides });
export const thoughtOf = (thesis: string): WriteJournalEntry =>
  ({ thesis, expectation: null, emotion: null, reviewOn: null, instrumentId: null, transactionId: null, recommendationId: null, aiAllowed: false });

type Outcome = "waiting" | "conflict" | Partial<Extract<SyncOperationResult, { status: "failed" }>>;

/** Leaves a change on the device, as if it was made before the page was opened. */
export async function leaveChange(change: Pick<Change, "entity" | "data"> & Partial<Pick<Change, "seen" | "entityId">>, outcome: Outcome = "waiting") {
  const full = { id: crypto.randomUUID(), entityId: change.seen?.id ?? crypto.randomUUID(), seen: null, ...change } as Change;
  await writeOperation(ACCOUNT, full.entityId, (chain) => planChange(chain, full));
  if (outcome === "conflict") await settleOperations([{ id: full.id, status: "conflict", entityId: full.entityId }]);
  else if (outcome !== "waiting") await settleOperations([{ id: full.id, status: "failed", code: "VALIDATION_ERROR", message: "", issues: [], retry: false, ...outcome }]);
  return full;
}
