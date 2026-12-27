import { and, asc, eq, inArray, isNull, lte, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { authSessions } from "../schema/auth.js";
import { accountDeletions, pushSubscriptions, users } from "../schema/core.js";
import { withLockedUserTransaction, type UserTransactionContext } from "../transaction.js";

export type AccountDeletionRow = typeof accountDeletions.$inferSelect;

type Trace = Pick<UserTransactionContext, "traceId">;

export class AccountDeletionRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  async find(): Promise<AccountDeletionRow | undefined> {
    const [found] = await this.db.select().from(accountDeletions).where(this.isOwn);
    return found;
  }

  /**
   * Signs the user out everywhere, which also ends the notifications on their
   * devices. Asking again does that again, but does not move the day.
   */
  async request(graceDays: number, { traceId }: Trace): Promise<AccountDeletionRow> {
    return withLockedUserTransaction(this.db, { userId: this.ownerUserId, actorType: "user", traceId }, "account-deletion", async (transaction) => {
      await transaction.insert(accountDeletions)
        .values({ userId: this.ownerUserId, scheduledFor: sql`now() + make_interval(hours => ${graceDays * 24}::integer)` })
        .onConflictDoNothing({ target: accountDeletions.userId });
      await transaction.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, this.ownerUserId));
      await transaction.delete(authSessions).where(inArray(authSessions.userId, transaction.select({ id: users.authUserId }).from(users).where(eq(users.id, this.ownerUserId))));
      const planned = await new AccountDeletionRepository(transaction, this.ownerUserId).find();
      if (planned === undefined) throw new Error("The deletion was not stored");
      return planned;
    });
  }

  /** Does nothing when none is planned. */
  async cancel({ traceId }: Trace): Promise<void> {
    await withLockedUserTransaction(this.db, { userId: this.ownerUserId, actorType: "user", traceId }, "account-deletion", (transaction) =>
      transaction.delete(accountDeletions).where(this.isOwn));
  }

  private get isOwn() {
    return eq(accountDeletions.userId, this.ownerUserId);
  }
}

/** Accounts whose time to change one's mind is over, the longest ago first. */
export async function listDueAccountDeletions(db: IunoDatabase): Promise<string[]> {
  const due = await db.select({ id: accountDeletions.id }).from(accountDeletions)
    .where(and(isNull(accountDeletions.deletedAt), lte(accountDeletions.scheduledFor, sql`now()`)))
    .orderBy(asc(accountDeletions.scheduledFor), asc(accountDeletions.id));
  return due.map(({ id }) => id);
}

/**
 * Removes everything about the user who asked for this. The database refuses it
 * before it is due, and to any other role. False when it was called off or done.
 */
export async function purgeAccount(db: IunoDatabase, deletionId: string): Promise<boolean> {
  return db.transaction(async (transaction) => {
    // Everything goes in one statement, which can take a while after years of use.
    await transaction.execute(sql`set local statement_timeout = '5min'`);
    await transaction.execute(sql`set local role iuno_worker`);
    const result = await transaction.select({ done: sql<boolean>`purged` }).from(sql`public.iuno_purge_account(${deletionId}) as purged`);
    return result[0]?.done === true;
  });
}
