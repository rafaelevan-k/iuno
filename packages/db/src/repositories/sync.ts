import { and, asc, count, desc, eq, gt, isNotNull, lt, max, min, ne, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { syncChanges, syncOperations, userSettings } from "../schema/core.js";
import { readAtOneMoment, withLockedUserTransaction, withUserTransaction } from "../transaction.js";

export type SyncOperationRow = typeof syncOperations.$inferSelect;
export type SyncChangeRow = Pick<typeof syncChanges.$inferSelect, "entityType" | "entityId" | "changeNumber">;
/** What belongs to the journal is encrypted with the key of that version. */
export type SyncPayload = Pick<SyncOperationRow, "payload" | "keyVersion">;
export type SyncOperationIdentity = Pick<SyncOperationRow, "clientOperationId" | "entityType" | "operation" | "payloadHash"> & { entityId: string };

/** What an operation came to. Only what is completed, or waits for the user, keeps a payload. */
export type SyncEnding =
  | ({ status: "completed"; outcome: string; entityId: string; entityVersion: number | null } & Partial<SyncPayload>)
  | ({ status: "conflict"; entityId: string } & SyncPayload)
  | { status: "failed"; errorCode: string };

const keptDays = (defaultDays: number) =>
  sql`make_interval(days => coalesce((select (${userSettings.retentionDays} ->> 'syncPayloads')::integer from ${userSettings} where ${userSettings.userId} = ${syncOperations.userId}), ${defaultDays}::integer))`;

/**
 * Empties what was completed longer ago than its owner wants to keep it, and
 * forgets what failed that long ago, because that changed nothing. What still
 * waits for the user stays. `defaultDays` is for those who never changed their settings.
 */
export async function purgeSyncPayloads(db: IunoDatabase, defaultDays: number): Promise<number> {
  const oldest = sql`now() - ${keptDays(defaultDays)}`;
  const emptied = await db.update(syncOperations).set({ payload: null, keyVersion: null })
    .where(and(eq(syncOperations.status, "completed"), isNotNull(syncOperations.payload), lt(syncOperations.completedAt, oldest)))
    .returning({ id: syncOperations.id });
  const forgotten = await db.delete(syncOperations)
    .where(and(eq(syncOperations.status, "failed"), lt(syncOperations.updatedAt, oldest)))
    .returning({ id: syncOperations.id });
  return emptied.length + forgotten.length;
}

/** How many encrypted payloads there are per version of the key. */
export async function countSyncKeys(db: IunoDatabase): Promise<{ keyVersion: number; entries: number }[]> {
  return db.select({ keyVersion: sql<number>`${syncOperations.keyVersion}`, entries: count() }).from(syncOperations)
    .where(isNotNull(syncOperations.keyVersion))
    .groupBy(syncOperations.keyVersion)
    .orderBy(asc(syncOperations.keyVersion));
}

/** Puts up to `limit` payloads that have another key through `encryptAgain`. Gives how many there were. */
export async function encryptSyncAgain(
  db: IunoDatabase,
  { keyVersion, limit, traceId }: { keyVersion: number; limit: number; traceId: string },
  encryptAgain: (operation: SyncOperationRow) => SyncPayload,
): Promise<number> {
  const hasOtherKey = ne(syncOperations.keyVersion, keyVersion);
  const [first] = await db.select({ userId: syncOperations.userId }).from(syncOperations).where(hasOtherKey).limit(1);
  if (first === undefined) return 0;
  return withUserTransaction(db, { userId: first.userId, actorType: "system", traceId }, async (transaction) => {
    const operations = await transaction.select().from(syncOperations)
      .where(and(eq(syncOperations.userId, first.userId), hasOtherKey))
      .orderBy(asc(syncOperations.id))
      .limit(limit)
      .for("update");
    for (const operation of operations) {
      const { payload, keyVersion: version } = encryptAgain(operation);
      await transaction.update(syncOperations).set({ payload, keyVersion: version }).where(eq(syncOperations.id, operation.id));
    }
    return operations.length;
  });
}

export class SyncRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /**
   * Runs the change of one operation and the note of how it ended as one step,
   * while no other operation of this user runs. `work` must use the handle that it
   * gets for everything, also for what other repositories do.
   */
  withOperation<Result>(context: { traceId: string }, work: (sync: SyncRepository, transaction: IunoDatabase) => Promise<Result>): Promise<Result> {
    return withLockedUserTransaction(this.db, { userId: this.ownerUserId, actorType: "user", traceId: context.traceId }, "sync", (transaction) => work(new SyncRepository(transaction, this.ownerUserId), transaction));
  }

  async find(clientOperationId: string): Promise<SyncOperationRow | undefined> {
    const [row] = await this.db.select().from(syncOperations).where(this.isOwn(clientOperationId));
    return row;
  }

  /** Notes how an operation ended. One that failed before can still end differently. */
  async record(operation: SyncOperationIdentity, ending: SyncEnding): Promise<void> {
    const { clientOperationId, ...identity } = operation;
    const failed = ending.status === "failed";
    const values = {
      ...identity,
      entityId: failed ? operation.entityId : ending.entityId,
      status: ending.status,
      payload: failed ? null : ending.payload ?? null,
      keyVersion: failed ? null : ending.keyVersion ?? null,
      outcome: ending.status === "completed" ? ending.outcome : null,
      entityVersion: ending.status === "completed" ? ending.entityVersion : null,
      lastErrorCode: failed ? ending.errorCode : null,
      completedAt: ending.status === "completed" ? sql`now()` : null,
    };
    await this.db.insert(syncOperations)
      .values({ ...values, clientOperationId, userId: this.ownerUserId, attemptCount: 1 })
      .onConflictDoUpdate({
        target: [syncOperations.userId, syncOperations.clientOperationId],
        set: { ...values, attemptCount: sql`${syncOperations.attemptCount} + 1` },
        setWhere: eq(syncOperations.status, "failed"),
      });
  }

  /** The user chose. The payload stays as it was, so that what was not chosen can still be found for a while. */
  async settle(clientOperationId: string, ending: { outcome: string; entityId: string; entityVersion: number | null }): Promise<void> {
    await this.db.update(syncOperations).set({ ...ending, status: "completed", completedAt: sql`now()` }).where(this.isOwn(clientOperationId));
  }

  /** The oldest first, and how many there are altogether. */
  async listConflicts(limit: number): Promise<{ rows: SyncOperationRow[]; total: number }> {
    const isOpen = and(eq(syncOperations.userId, this.ownerUserId), eq(syncOperations.status, "conflict"));
    const rows = await this.db.select().from(syncOperations).where(isOpen).orderBy(asc(syncOperations.createdAt), asc(syncOperations.id)).limit(limit);
    const [counted] = await this.db.select({ total: count() }).from(syncOperations).where(isOpen);
    return { rows, total: counted?.total ?? 0 };
  }

  /** How many conflicts wait for the user, since when, and why changes were refused. */
  async summarize(): Promise<{ conflictCount: number; oldestConflictAt: Date | null; rejected: { code: string | null; count: number; latestAt: Date }[] }> {
    const withStatus = (status: string) => and(eq(syncOperations.userId, this.ownerUserId), eq(syncOperations.status, status));
    const [conflicts] = await this.db.select({ conflictCount: count(), oldestConflictAt: min(syncOperations.createdAt) }).from(syncOperations).where(withStatus("conflict"));
    const latestAt = max(syncOperations.updatedAt);
    const rejected = await this.db.select({ code: syncOperations.lastErrorCode, count: count(), latestAt }).from(syncOperations)
      .where(withStatus("failed"))
      .groupBy(syncOperations.lastErrorCode)
      .orderBy(desc(latestAt));
    return { conflictCount: conflicts?.conflictCount ?? 0, oldestConflictAt: conflicts?.oldestConflictAt ?? null, rejected: rejected.map((row) => ({ ...row, latestAt: row.latestAt! })) };
  }

  /** Whether anything, of any user, was ever stored under this ID. */
  async isIdTaken(entityType: string, entityId: string): Promise<boolean> {
    // Only the database knows about the other users.
    const [answer] = await this.db.select({ isTaken: sql<boolean>`public.iuno_is_id_taken(${entityType}, ${entityId})` }).from(sql`(select 1) as one`);
    return answer?.isTaken ?? true;
  }

  /** Whether this user ever had it, also when it was purged since. */
  async everHad(entityType: string, entityId: string): Promise<boolean> {
    const rows = await this.db.select({ id: syncChanges.entityId }).from(syncChanges)
      .where(and(eq(syncChanges.entityType, entityType), eq(syncChanges.entityId, entityId), eq(syncChanges.userId, this.ownerUserId)));
    return rows.length > 0;
  }

  /** What changed after this number, in that order, and the latest number. `read` sees everything as it was at that moment. */
  async readChanges<Result>({ after, limit }: { after: number; limit: number }, read: (found: { latest: number; changes: SyncChangeRow[] }, transaction: IunoDatabase) => Promise<Result>): Promise<Result> {
    return readAtOneMoment(this.db, async (transaction) => {
      const changes = await transaction.select({ entityType: syncChanges.entityType, entityId: syncChanges.entityId, changeNumber: syncChanges.changeNumber }).from(syncChanges)
        .where(and(eq(syncChanges.userId, this.ownerUserId), gt(syncChanges.changeNumber, after)))
        .orderBy(asc(syncChanges.changeNumber))
        .limit(limit);
      const [last] = await transaction.select({ latest: max(syncChanges.changeNumber) }).from(syncChanges).where(eq(syncChanges.userId, this.ownerUserId));
      return read({ latest: last?.latest ?? 0, changes }, transaction);
    });
  }

  private isOwn(clientOperationId: string) {
    return and(eq(syncOperations.userId, this.ownerUserId), eq(syncOperations.clientOperationId, clientOperationId));
  }
}
