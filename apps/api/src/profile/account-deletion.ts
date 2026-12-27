import { ACCOUNT_DELETION_GRACE_DAYS, type AccountDeletion, type CurrentAccountDeletion } from "@iuno/contracts";
import { listDueAccountDeletions, purgeAccount, type AccountDeletionRepository, type AccountDeletionRow, type IunoDatabase } from "@iuno/db";

import type { MutationContext } from "../http/idempotency.js";

type Trace = Pick<MutationContext, "traceId">;

export class AccountDeletionService {
  constructor(private readonly deletions: AccountDeletionRepository) {}

  /** Ends every session of the user, the one that asks included. */
  async request({ traceId }: Trace): Promise<AccountDeletion> {
    return toAccountDeletion(await this.deletions.request(ACCOUNT_DELETION_GRACE_DAYS, { traceId }));
  }

  async current(): Promise<CurrentAccountDeletion> {
    const row = await this.deletions.find();
    return { deletion: row === undefined ? null : toAccountDeletion(row) };
  }

  async cancel({ traceId }: Trace): Promise<void> {
    await this.deletions.cancel({ traceId });
  }
}

export type AccountDeletionOperations = Pick<AccountDeletionService, "request" | "current" | "cancel">;

const toAccountDeletion = ({ id, requestedAt, scheduledFor }: AccountDeletionRow): AccountDeletion => ({ id, requestedAt: requestedAt.toISOString(), scheduledFor: scheduledFor.toISOString() });

/** An account that cannot be removed does not keep the others waiting; afterwards it still counts as a failure. */
export async function deleteDueAccounts(db: IunoDatabase, { signal }: { signal: AbortSignal }): Promise<void> {
  const failures: unknown[] = [];
  for (const id of await listDueAccountDeletions(db)) {
    if (signal.aborted) return;
    await purgeAccount(db, id).catch((error: unknown) => failures.push(error));
  }
  if (failures.length > 0) throw failures[0];
}
