import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, lte, ne, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { instruments, journalEntries, recommendations, transactions, userSettings } from "../schema/core.js";
import { withLockedUserTransaction, withUserTransaction } from "../transaction.js";
import { followReviewDate } from "./outcome-reviews.js";

export type JournalEntryRow = typeof journalEntries.$inferSelect;
/** The texts of an entry, encrypted with the key of that version. */
export type JournalTexts = Pick<JournalEntryRow, "thesis" | "expectation" | "emotion" | "keyVersion">;
export type JournalEntryRecord = JournalTexts & Pick<JournalEntryRow, "reviewAt" | "instrumentId" | "transactionId" | "recommendationId" | "aiProcessingConsent">;

export type JournalEntryDetailRow = JournalEntryRow & {
  instrument: Pick<typeof instruments.$inferSelect, "id" | "assetClass" | "symbol" | "name"> | null;
  transaction: Pick<typeof transactions.$inferSelect, "id" | "type" | "grossAmount" | "occurredAt"> | null;
  recommendation: Pick<typeof recommendations.$inferSelect, "id" | "action" | "summary" | "createdAt"> | null;
};

export type JournalEmotionRow = Pick<JournalEntryRow, "id" | "instrumentId" | "transactionId" | "recommendationId" | "emotion" | "keyVersion" | "createdAt">;

export type JournalPosition = { createdAt: Date; id: string };
export type JournalListOptions = {
  instrumentId?: string | undefined;
  transactionId?: string | undefined;
  recommendationId?: string | undefined;
  /** Only what is to be reviewed at this moment or before. */
  reviewBy?: Date | undefined;
  /** Only entries that their owner lets AI read. */
  aiAllowed?: true | undefined;
  after?: JournalPosition | undefined;
  limit: number;
};

/**
 * Removes for good what was deleted longer ago than its owner wants to keep it.
 * `defaultDays` is for those who never changed their settings.
 */
export async function purgeDeletedJournalEntries(db: IunoDatabase, defaultDays: number): Promise<number> {
  const kept = sql`coalesce((select (${userSettings.retentionDays} ->> 'deletedJournals')::integer from ${userSettings} where ${userSettings.userId} = ${journalEntries.userId}), ${defaultDays}::integer)`;
  const purged = await db.delete(journalEntries)
    .where(and(isNotNull(journalEntries.deletedAt), lt(journalEntries.deletedAt, sql`now() - make_interval(days => ${kept})`)))
    .returning({ id: journalEntries.id });
  return purged.length;
}

/** How many entries there are per version of the key, deleted ones included. */
export async function countJournalKeys(db: IunoDatabase): Promise<{ keyVersion: number; entries: number }[]> {
  return db.select({ keyVersion: journalEntries.keyVersion, entries: sql<number>`count(*)`.mapWith(Number) }).from(journalEntries)
    .groupBy(journalEntries.keyVersion)
    .orderBy(asc(journalEntries.keyVersion));
}

/** Puts up to `limit` entries that have another key through `encryptAgain`. Gives how many there were. */
export async function encryptJournalAgain(
  db: IunoDatabase,
  { keyVersion, limit, traceId }: { keyVersion: number; limit: number; traceId: string },
  encryptAgain: (entry: JournalEntryRow) => JournalTexts,
): Promise<number> {
  const [first] = await db.select({ userId: journalEntries.userId }).from(journalEntries).where(ne(journalEntries.keyVersion, keyVersion)).limit(1);
  if (first === undefined) return 0;
  // One user at a time, because that is whose audit trail it ends up in.
  return withUserTransaction(db, { userId: first.userId, actorType: "system", traceId }, async (transaction) => {
    const entries = await transaction.select().from(journalEntries)
      .where(and(eq(journalEntries.userId, first.userId), ne(journalEntries.keyVersion, keyVersion)))
      .orderBy(asc(journalEntries.id))
      .limit(limit)
      // An edit at the same moment waits, or was first and is what gets read here.
      .for("update");
    for (const entry of entries) await transaction.update(journalEntries).set(encryptAgain(entry)).where(eq(journalEntries.id, entry.id));
    return entries.length;
  });
}

export class JournalRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Runs a check-then-write while nothing else changes this journal. */
  withJournalTransaction<Result>({ traceId }: { traceId: string }, work: (journal: JournalRepository) => Promise<Result>): Promise<Result> {
    return withLockedUserTransaction(this.db, { userId: this.ownerUserId, actorType: "user", traceId }, "journal", (transaction) => work(new JournalRepository(transaction, this.ownerUserId)));
  }

  /** The entry as it is stored, a deleted one included. */
  async findRow(id: string): Promise<JournalEntryRow | undefined> {
    const [row] = await this.db.select().from(journalEntries).where(this.isOwn(id));
    return row;
  }

  async get(id: string): Promise<JournalEntryDetailRow | undefined> {
    const [row] = await this.select().where(and(this.isOwn(id), isNull(journalEntries.deletedAt)));
    return row && toDetail(row);
  }

  /** Those of these entries that are not deleted, in no particular order. */
  async listByIds(ids: string[]): Promise<JournalEntryDetailRow[]> {
    if (ids.length === 0) return [];
    const rows = await this.select().where(and(inArray(journalEntries.id, ids), eq(journalEntries.userId, this.ownerUserId), isNull(journalEntries.deletedAt)));
    return rows.map(toDetail);
  }

  /** The newest first, without the deleted ones. */
  async list({ instrumentId, transactionId, recommendationId, reviewBy, aiAllowed, after, limit }: JournalListOptions): Promise<JournalEntryDetailRow[]> {
    const rows = await this.select()
      .where(and(
        eq(journalEntries.userId, this.ownerUserId),
        isNull(journalEntries.deletedAt),
        instrumentId === undefined ? undefined : eq(journalEntries.instrumentId, instrumentId),
        transactionId === undefined ? undefined : eq(journalEntries.transactionId, transactionId),
        recommendationId === undefined ? undefined : eq(journalEntries.recommendationId, recommendationId),
        reviewBy && lte(journalEntries.reviewAt, reviewBy),
        aiAllowed && eq(journalEntries.aiProcessingConsent, true),
        after && sql`(${journalEntries.createdAt}, ${journalEntries.id}) < (${after.createdAt.toISOString()}::timestamptz, ${after.id}::uuid)`,
      ))
      .orderBy(desc(journalEntries.createdAt), desc(journalEntries.id))
      .limit(limit);
    return rows.map(toDetail);
  }

  /** Everything that was noted down, the newest first, without the texts other than the feeling. */
  async listEmotions(): Promise<JournalEmotionRow[]> {
    const { id, instrumentId, transactionId, recommendationId, emotion, keyVersion, createdAt } = journalEntries;
    return this.db.select({ id, instrumentId, transactionId, recommendationId, emotion, keyVersion, createdAt }).from(journalEntries)
      .where(and(eq(journalEntries.userId, this.ownerUserId), isNull(journalEntries.deletedAt)))
      .orderBy(desc(createdAt), desc(id));
  }

  /** The caller chooses the ID, because the encryption ties the texts to it. */
  async create(id: string, record: JournalEntryRecord): Promise<JournalEntryRow> {
    // Whole milliseconds, which is what a cursor can hold.
    const now = sql`date_trunc('milliseconds', now())`;
    const [created] = await this.db.insert(journalEntries).values({ ...record, id, userId: this.ownerUserId, createdAt: now, updatedAt: now }).returning();
    if (created === undefined) throw new Error("The journal entry was not returned");
    await followReviewDate(this.db, created);
    return created;
  }

  async change(id: string, change: JournalEntryRecord | { deletedAt: Date | null }): Promise<JournalEntryRow> {
    const [changed] = await this.db.update(journalEntries).set({ ...change, version: sql`${journalEntries.version} + 1` }).where(this.isOwn(id)).returning();
    if (changed === undefined) throw new Error("The journal entry was not returned");
    await followReviewDate(this.db, changed);
    return changed;
  }

  /** The ID in the catalog, also when the instrument was merged into another one. */
  async findInstrumentId(id: string): Promise<string | undefined> {
    const [row] = await this.db.select({ id: sql<string>`coalesce(${instruments.mergedIntoId}, ${instruments.id})` }).from(instruments).where(eq(instruments.id, id));
    return row?.id;
  }

  async ownsTransaction(id: string): Promise<boolean> {
    const rows = await this.db.select({ id: transactions.id }).from(transactions).where(and(eq(transactions.id, id), eq(transactions.userId, this.ownerUserId)));
    return rows.length > 0;
  }

  async ownsRecommendation(id: string): Promise<boolean> {
    const rows = await this.db.select({ id: recommendations.id }).from(recommendations).where(and(eq(recommendations.id, id), eq(recommendations.userId, this.ownerUserId)));
    return rows.length > 0;
  }

  private select() {
    return this.db.select({
      entry: journalEntries,
      instrument: { id: instruments.id, assetClass: instruments.assetClass, symbol: instruments.symbol, name: instruments.name },
      transaction: { id: transactions.id, type: transactions.type, grossAmount: transactions.grossAmount, occurredAt: transactions.occurredAt },
      recommendation: { id: recommendations.id, action: recommendations.action, summary: recommendations.summary, createdAt: recommendations.createdAt },
    }).from(journalEntries)
      .leftJoin(instruments, eq(instruments.id, journalEntries.instrumentId))
      .leftJoin(transactions, eq(transactions.id, journalEntries.transactionId))
      .leftJoin(recommendations, eq(recommendations.id, journalEntries.recommendationId));
  }

  private isOwn(id: string) {
    return and(eq(journalEntries.id, id), eq(journalEntries.userId, this.ownerUserId));
  }
}

const toDetail = ({ entry, ...links }: { entry: JournalEntryRow } & Pick<JournalEntryDetailRow, "instrument" | "transaction" | "recommendation">): JournalEntryDetailRow => ({ ...entry, ...links });
