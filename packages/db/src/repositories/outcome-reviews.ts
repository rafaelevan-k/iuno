import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lte, min, ne, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { decisionLogs, instruments, journalEntries, outcomeReviews, recommendations, transactions } from "../schema/core.js";
import { withLockedUserTransaction, withUserTransaction } from "../transaction.js";

export type OutcomeReviewRow = typeof outcomeReviews.$inferSelect;
export type OutcomeReviewDetailRow = OutcomeReviewRow & {
  entry: Pick<typeof journalEntries.$inferSelect, "id" | "userId" | "thesis" | "keyVersion" | "instrumentId" | "transactionId" | "recommendationId" | "createdAt"> | null;
  decision: Pick<typeof decisionLogs.$inferSelect, "id" | "decision" | "reason" | "recommendationId" | "decidedAt"> | null;
  instrument: Pick<typeof instruments.$inferSelect, "id" | "assetClass" | "symbol" | "name"> | null;
  recommendation: Pick<typeof recommendations.$inferSelect, "id" | "action" | "summary" | "createdAt"> | null;
};
/** What the user answers, with what was known at that moment. */
export type OutcomeReviewAnswer = {
  completedAt: Date;
  thesisStatus: string;
  triggersChecked: boolean;
  lesson: string | null;
  keyVersion: number | null;
  process: unknown[];
  outcomes: unknown[];
  formulaVersion: string;
};
/** What a review looks back at: exactly one of the two. */
export type OutcomeReviewSource = Pick<OutcomeReviewRow, "journalEntryId" | "decisionId">;

export type OutcomeReviewListOptions = { limit: number } & (
  /** What is due first comes first. */
  | { status: "open"; dueBy?: string | undefined; after?: { dueOn: string; id: string } | undefined }
  /** The last one that was completed comes first. */
  | { status: "completed"; after?: { completedAt: Date; id: string } | undefined }
);

const isOpen = isNull(outcomeReviews.completedAt);

/** Plans a review of an entry or a decision, or moves the one that is still open. */
async function openReview(db: IunoDatabase, userId: string, { journalEntryId, decisionId }: OutcomeReviewSource, dueOn: string): Promise<void> {
  await db.insert(outcomeReviews).values({ userId, journalEntryId, decisionId, dueOn }).onConflictDoUpdate({
    target: journalEntryId === null ? outcomeReviews.decisionId : outcomeReviews.journalEntryId,
    targetWhere: isOpen,
    // On another day it is news again.
    set: { dueOn, notifiedAt: null, version: sql`${outcomeReviews.version} + 1` },
    setWhere: ne(outcomeReviews.dueOn, dueOn),
  });
}

/** Keeps the open review of an entry on its review date. Call it after every change of an entry, in the same transaction. */
export async function followReviewDate(db: IunoDatabase, { id, userId, reviewAt, deletedAt }: Pick<typeof journalEntries.$inferSelect, "id" | "userId" | "reviewAt" | "deletedAt">): Promise<void> {
  if (reviewAt === null || deletedAt !== null) {
    await db.delete(outcomeReviews).where(and(eq(outcomeReviews.journalEntryId, id), isOpen));
    return;
  }
  const [day] = await db.select({ dueOn: sql<string>`(${journalEntries.reviewAt} at time zone 'Asia/Jakarta')::date::text` }).from(journalEntries).where(eq(journalEntries.id, id));
  if (day === undefined) throw new Error("The journal entry was not found");
  await openReview(db, userId, { journalEntryId: id, decisionId: null }, day.dueOn);
}

/** A new decision settles what was put off before, or puts it off again. Call it in the same transaction. */
export async function followDecision(db: IunoDatabase, { id, userId, recommendationId, reviewOn }: Pick<typeof decisionLogs.$inferSelect, "id" | "userId" | "recommendationId" | "reviewOn">): Promise<void> {
  const decisions = db.select({ id: decisionLogs.id }).from(decisionLogs).where(eq(decisionLogs.recommendationId, recommendationId));
  await db.delete(outcomeReviews).where(and(inArray(outcomeReviews.decisionId, decisions), isOpen));
  if (reviewOn !== null) await openReview(db, userId, { journalEntryId: null, decisionId: id }, reviewOn);
}

/** Who has a review that is due and does not know it yet. */
export async function listUserIdsWithNewDueReviews(db: IunoDatabase, today: string): Promise<string[]> {
  const rows = await db.selectDistinct({ id: outcomeReviews.userId }).from(outcomeReviews)
    .where(and(isOpen, isNull(outcomeReviews.notifiedAt), lte(outcomeReviews.dueOn, today)))
    .orderBy(asc(outcomeReviews.userId));
  return rows.map(({ id }) => id);
}

/** How many lessons there are per version of the key. */
export async function countReviewKeys(db: IunoDatabase): Promise<{ keyVersion: number; entries: number }[]> {
  return db.select({ keyVersion: sql<number>`${outcomeReviews.keyVersion}`, entries: count() }).from(outcomeReviews)
    .where(isNotNull(outcomeReviews.keyVersion))
    .groupBy(outcomeReviews.keyVersion)
    .orderBy(asc(outcomeReviews.keyVersion));
}

/** Puts up to `limit` lessons that have another key through `encryptAgain`. Gives how many there were. */
export async function encryptReviewsAgain(
  db: IunoDatabase,
  { keyVersion, limit, traceId }: { keyVersion: number; limit: number; traceId: string },
  encryptAgain: (review: Pick<OutcomeReviewRow, "id" | "userId"> & { lesson: string; keyVersion: number }) => { lesson: string; keyVersion: number },
): Promise<number> {
  const hasOtherKey = ne(outcomeReviews.keyVersion, keyVersion);
  const [first] = await db.select({ userId: outcomeReviews.userId }).from(outcomeReviews).where(hasOtherKey).limit(1);
  if (first === undefined) return 0;
  return withUserTransaction(db, { userId: first.userId, actorType: "system", traceId }, async (transaction) => {
    const { id, userId, lesson, keyVersion: version } = outcomeReviews;
    const reviews = await transaction.select({ id, userId, lesson, version }).from(outcomeReviews)
      .where(and(eq(userId, first.userId), hasOtherKey))
      .orderBy(asc(id))
      .limit(limit)
      // An answer that changes at the same moment waits, or was first and is what gets read here.
      .for("update");
    for (const review of reviews) {
      if (review.lesson === null || review.version === null) throw new Error("A key without a text");
      await transaction.update(outcomeReviews).set(encryptAgain({ id: review.id, userId: review.userId, lesson: review.lesson, keyVersion: review.version })).where(eq(id, review.id));
    }
    return reviews.length;
  });
}

/** What one user looks back at. A review of a journal entry is not there while that entry is deleted. */
export class OutcomeReviewRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Runs a check-then-write while neither the reviews nor the journal change. `work` also gets the transaction. */
  withReviewTransaction<Result>(
    context: { traceId: string; actorType?: "user" | "system" },
    work: (reviews: OutcomeReviewRepository, transaction: IunoDatabase) => Promise<Result>,
  ): Promise<Result> {
    return withLockedUserTransaction(this.db, { userId: this.ownerUserId, actorType: "user", ...context }, "journal", (transaction) => work(new OutcomeReviewRepository(transaction, this.ownerUserId), transaction));
  }

  async get(id: string): Promise<OutcomeReviewDetailRow | undefined> {
    const [row] = await this.select().where(and(this.isOwn, eq(outcomeReviews.id, id)));
    return row && toDetail(row);
  }

  async list(options: OutcomeReviewListOptions): Promise<OutcomeReviewDetailRow[]> {
    const { id, dueOn, completedAt } = outcomeReviews;
    const query = this.select();
    const rows = await (options.status === "open"
      ? query.where(and(
        this.isOwn,
        isOpen,
        options.dueBy === undefined ? undefined : lte(dueOn, options.dueBy),
        options.after && sql`(${dueOn}, ${id}) > (${options.after.dueOn}::date, ${options.after.id}::uuid)`,
      )).orderBy(asc(dueOn), asc(id))
      : query.where(and(
        this.isOwn,
        isNotNull(completedAt),
        options.after && sql`(${completedAt}, ${id}) < (${options.after.completedAt.toISOString()}::timestamptz, ${options.after.id}::uuid)`,
      )).orderBy(desc(completedAt), desc(id))
    ).limit(options.limit);
    return rows.map(toDetail);
  }

  /** How many are open, how many of those are due, and when the first one is. */
  async countOpen(today: string): Promise<{ open: number; due: number; nextDueOn: string | null }> {
    const [row] = await this.db
      .select({ open: count(), due: sql<number>`count(*) filter (where ${outcomeReviews.dueOn} <= ${today}::date)`.mapWith(Number), nextDueOn: min(outcomeReviews.dueOn) })
      .from(outcomeReviews)
      .leftJoin(journalEntries, eq(journalEntries.id, outcomeReviews.journalEntryId))
      .where(and(this.isOwn, isOpen));
    return row ?? { open: 0, due: 0, nextDueOn: null };
  }

  /** What was answered since then, in no particular order. */
  async listAnswers(since: Date): Promise<Pick<OutcomeReviewRow, "thesisStatus" | "process">[]> {
    return this.db.select({ thesisStatus: outcomeReviews.thesisStatus, process: outcomeReviews.process }).from(outcomeReviews)
      .leftJoin(journalEntries, eq(journalEntries.id, outcomeReviews.journalEntryId))
      .where(and(this.isOwn, gte(outcomeReviews.completedAt, since)));
  }

  /** What is due and was not announced yet, the longest due first. */
  async listNewDue(today: string): Promise<OutcomeReviewDetailRow[]> {
    const rows = await this.select().where(and(this.isOwn, isOpen, isNull(outcomeReviews.notifiedAt), lte(outcomeReviews.dueOn, today))).orderBy(asc(outcomeReviews.dueOn), asc(outcomeReviews.id));
    return rows.map(toDetail);
  }

  async markAnnounced(ids: string[]): Promise<void> {
    await this.db.update(outcomeReviews).set({ notifiedAt: sql`now()` }).where(and(eq(outcomeReviews.userId, this.ownerUserId), inArray(outcomeReviews.id, ids)));
  }

  async complete(id: string, answer: OutcomeReviewAnswer): Promise<OutcomeReviewRow> {
    const [completed] = await this.db.update(outcomeReviews).set({ ...answer, version: sql`${outcomeReviews.version} + 1` })
      .where(and(eq(outcomeReviews.id, id), eq(outcomeReviews.userId, this.ownerUserId))).returning();
    if (completed === undefined) throw new Error("The review was not returned");
    return completed;
  }

  /**
   * Chooses when to look back at something next; null for never. The review date
   * of a journal entry changes with it, so that the journal tells the same.
   */
  async plan({ journalEntryId, decisionId }: OutcomeReviewSource, dueOn: string | null): Promise<void> {
    if (journalEntryId !== null) {
      const [entry] = await this.db.update(journalEntries)
        .set({ reviewAt: dueOn === null ? null : sql`${dueOn}::date::timestamp at time zone 'Asia/Jakarta'`, version: sql`${journalEntries.version} + 1` })
        .where(and(eq(journalEntries.id, journalEntryId), eq(journalEntries.userId, this.ownerUserId)))
        .returning();
      if (entry === undefined) throw new Error("The journal entry was not returned");
      await followReviewDate(this.db, entry);
    } else if (dueOn !== null) {
      await openReview(this.db, this.ownerUserId, { journalEntryId, decisionId }, dueOn);
    }
  }

  private select() {
    const { id, userId, thesis, keyVersion, instrumentId, transactionId, recommendationId, createdAt } = journalEntries;
    return this.db.select({
      review: outcomeReviews,
      entry: { id, userId, thesis, keyVersion, instrumentId, transactionId, recommendationId, createdAt },
      decision: { id: decisionLogs.id, decision: decisionLogs.decision, reason: decisionLogs.reason, recommendationId: decisionLogs.recommendationId, decidedAt: decisionLogs.decidedAt },
      instrument: { id: instruments.id, assetClass: instruments.assetClass, symbol: instruments.symbol, name: instruments.name },
      recommendation: { id: recommendations.id, action: recommendations.action, summary: recommendations.summary, createdAt: recommendations.createdAt },
    }).from(outcomeReviews)
      .leftJoin(journalEntries, eq(journalEntries.id, outcomeReviews.journalEntryId))
      .leftJoin(decisionLogs, eq(decisionLogs.id, outcomeReviews.decisionId))
      .leftJoin(transactions, eq(transactions.id, journalEntries.transactionId))
      .leftJoin(instruments, eq(instruments.id, sql`coalesce(${transactions.instrumentId}, ${journalEntries.instrumentId})`))
      .leftJoin(recommendations, eq(recommendations.id, sql`coalesce(${journalEntries.recommendationId}, ${transactions.recommendationId}, ${decisionLogs.recommendationId})`));
  }

  private get isOwn() {
    return and(eq(outcomeReviews.userId, this.ownerUserId), isNull(journalEntries.deletedAt));
  }
}

const toDetail = ({ review, ...about }: { review: OutcomeReviewRow } & Omit<OutcomeReviewDetailRow, keyof OutcomeReviewRow>): OutcomeReviewDetailRow => ({ ...review, ...about });
