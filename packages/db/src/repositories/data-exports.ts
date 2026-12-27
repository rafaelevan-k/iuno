import { and, eq, inArray, lte, ne, or, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { dataExportParts, dataExports, userSettings } from "../schema/core.js";
import { withLockedUserTransaction, withUserTransaction, type UserTransactionContext } from "../transaction.js";

export type DataExportRow = typeof dataExports.$inferSelect;
export type DataExportFile = { parts: readonly Uint8Array[]; sizeBytes: number; keyVersion: number };

/** How long the file can be fetched. */
const expiry = sql`now() + interval '24 hours'`;

type Trace = Pick<UserTransactionContext, "traceId">;

export class DataExportRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** The one that this session asked for last. */
  async findOfSession(sessionId: string): Promise<DataExportRow | undefined> {
    const [found] = await this.db.select().from(dataExports).where(and(this.isOwn, eq(dataExports.sessionId, sessionId)));
    return found;
  }

  async find(id: string): Promise<DataExportRow | undefined> {
    const [found] = await this.db.select().from(dataExports).where(and(this.isOwn, eq(dataExports.id, id)));
    return found;
  }

  /** Replaces the earlier one of this session, unless that is still being made. */
  async request(sessionId: string, { traceId }: Trace): Promise<DataExportRow> {
    return withLockedUserTransaction(this.db, { userId: this.ownerUserId, actorType: "user", traceId }, "data-export", async (transaction) => {
      const own = new DataExportRepository(transaction, this.ownerUserId);
      await transaction.delete(dataExports).where(and(this.isOwn, eq(dataExports.sessionId, sessionId), or(ne(dataExports.status, "queued"), lte(dataExports.expiresAt, sql`now()`))));
      const waiting = await own.findOfSession(sessionId);
      if (waiting !== undefined) return waiting;
      const [added] = await transaction.insert(dataExports).values({ userId: this.ownerUserId, sessionId, expiresAt: expiry }).returning();
      if (added === undefined) throw new Error("The export was not returned");
      return added;
    });
  }

  /** False when nobody waits for it any more, such as after signing out; then nothing is stored. */
  async complete(id: string, { parts, sizeBytes, keyVersion }: DataExportFile, { traceId }: Trace): Promise<boolean> {
    return withUserTransaction(this.db, { userId: this.ownerUserId, actorType: "worker", traceId }, async (transaction) => {
      const [ready] = await transaction
        .update(dataExports)
        .set({ status: "ready", completedAt: sql`now()`, expiresAt: expiry, sizeBytes, partCount: parts.length, keyVersion })
        .where(and(this.isOwn, eq(dataExports.id, id), eq(dataExports.status, "queued")))
        .returning({ id: dataExports.id });
      if (ready === undefined) return false;
      for (const [number, content] of parts.entries()) await transaction.insert(dataExportParts).values({ exportId: id, number, content });
      return true;
    });
  }

  async fail(id: string, { traceId }: Trace): Promise<void> {
    await withUserTransaction(this.db, { userId: this.ownerUserId, actorType: "worker", traceId }, (transaction) =>
      transaction.update(dataExports).set({ status: "failed", completedAt: sql`now()` }).where(and(this.isOwn, eq(dataExports.id, id), eq(dataExports.status, "queued"))));
  }

  /** One at a time, because together they can be large. */
  async readPart(id: string, number: number): Promise<Uint8Array | undefined> {
    const [part] = await this.db.select({ content: dataExportParts.content }).from(dataExportParts)
      .innerJoin(dataExports, eq(dataExports.id, dataExportParts.exportId))
      .where(and(this.isOwn, eq(dataExportParts.exportId, id), eq(dataExportParts.number, number)));
    return part?.content;
  }

  private get isOwn() {
    return eq(dataExports.userId, this.ownerUserId);
  }
}

/** Removes the files of every user that can no longer be fetched, and later also that there was one. Gives how many files there were. */
export async function deleteExpiredDataExports(db: IunoDatabase, defaultDays: number): Promise<number> {
  const over = lte(dataExports.expiresAt, sql`now()`);
  const removed = await db.delete(dataExportParts).where(inArray(dataExportParts.exportId, db.select({ id: dataExports.id }).from(dataExports).where(over))).returning({ exportId: dataExportParts.exportId });
  const kept = sql`coalesce((select (${userSettings.retentionDays} ->> 'exports')::integer from ${userSettings} where ${userSettings.userId} = ${dataExports.userId}), ${defaultDays}::integer)`;
  await db.delete(dataExports).where(and(over, sql`${dataExports.requestedAt} < now() - make_interval(days => ${kept})`));
  return new Set(removed.map(({ exportId }) => exportId)).size;
}
