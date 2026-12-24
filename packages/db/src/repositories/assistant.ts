import { and, asc, count, desc, eq, gt, inArray, ne, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { assistantMessageEvents, assistantMessages, assistantThreads, instruments, userSettings } from "../schema/core.js";
import { readAtOneMoment, withLockedUserTransaction, withUserTransaction } from "../transaction.js";

export type AssistantThreadRow = typeof assistantThreads.$inferSelect;
export type AssistantMessageRow = typeof assistantMessages.$inferSelect;
export type AssistantMessageStatus = "pending" | "running" | "completed" | "failed" | "cancelled";
/** The texts of a message, encrypted with the key of that version. */
export type AssistantTexts = Pick<AssistantMessageRow, "question" | "sent" | "answer" | "keyVersion">;
export type AssistantQuestionRecord = Pick<AssistantMessageRow, "id" | "question" | "keyVersion" | "dataKinds" | "instrumentId">;

export type AssistantProgress =
  | { type: "stage"; stage: "data" | "answer" }
  | { type: "retrying" | "failed"; reason: string }
  | { type: "completed"; answer: string }
  | { type: "cancelled" };
export type AssistantEventRow = Pick<typeof assistantMessageEvents.$inferSelect, "messageId" | "sequence" | "type" | "stage" | "reason" | "createdAt">;
export type AssistantMessageDetail = AssistantMessageRow & { instrument: Pick<typeof instruments.$inferSelect, "id" | "name"> | null; events: AssistantEventRow[] };

export type AssistantThreadPosition = { lastAskedAt: Date; id: string };
export type AssistantThreadListRow = AssistantThreadRow & { messageCount: number; first: Pick<AssistantMessageRow, "id" | "question" | "keyVersion"> };

const UNFINISHED: AssistantMessageStatus[] = ["pending", "running"];
/** Whole milliseconds, which is what a cursor can hold. */
const now = sql`date_trunc('milliseconds', now())`;

/** Removes conversations in which nothing was asked for longer than their owner wants to keep them. */
export async function deleteOldConversations(db: IunoDatabase, defaultDays: number): Promise<number> {
  const kept = sql`coalesce((select (${userSettings.retentionDays} ->> 'assistantConversations')::integer from ${userSettings} where ${userSettings.userId} = ${assistantThreads.userId}), ${defaultDays}::integer)`;
  const deleted = await db.delete(assistantThreads).where(sql`${assistantThreads.lastAskedAt} < now() - make_interval(days => ${kept})`).returning({ id: assistantThreads.id });
  return deleted.length;
}

/** How many messages there are per version of the key. */
export async function countAssistantKeys(db: IunoDatabase): Promise<{ keyVersion: number; entries: number }[]> {
  return db.select({ keyVersion: assistantMessages.keyVersion, entries: count() }).from(assistantMessages)
    .groupBy(assistantMessages.keyVersion)
    .orderBy(asc(assistantMessages.keyVersion));
}

/** Puts up to `limit` messages that have another key through `encryptAgain`. Gives how many there were. */
export async function encryptAssistantAgain(
  db: IunoDatabase,
  { keyVersion, limit, traceId }: { keyVersion: number; limit: number; traceId: string },
  encryptAgain: (message: AssistantMessageRow) => AssistantTexts,
): Promise<number> {
  const [first] = await db.select({ userId: assistantMessages.userId }).from(assistantMessages).where(ne(assistantMessages.keyVersion, keyVersion)).limit(1);
  if (first === undefined) return 0;
  return withUserTransaction(db, { userId: first.userId, actorType: "system", traceId }, async (transaction) => {
    const messages = await transaction.select().from(assistantMessages)
      .where(and(eq(assistantMessages.userId, first.userId), ne(assistantMessages.keyVersion, keyVersion)))
      .orderBy(asc(assistantMessages.id))
      .limit(limit)
      // An answer that is stored at the same moment waits, or was first and is what gets read here.
      .for("update");
    for (const message of messages) await transaction.update(assistantMessages).set(encryptAgain(message)).where(eq(assistantMessages.id, message.id));
    return messages.length;
  });
}

/** The conversations of one user with the assistant. */
export class AssistantRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Runs a check-then-write while nothing else changes these conversations. `work` also gets the transaction. */
  withConversation<Result>(context: { traceId: string; actorType: "user" | "worker" }, work: (conversations: AssistantRepository, transaction: IunoDatabase) => Promise<Result>): Promise<Result> {
    return withLockedUserTransaction(this.db, { userId: this.ownerUserId, ...context }, "assistant", (transaction) => work(new AssistantRepository(transaction, this.ownerUserId), transaction));
  }

  async createThread(): Promise<string> {
    const [created] = await this.db.insert(assistantThreads).values({ userId: this.ownerUserId, createdAt: now, lastAskedAt: now }).returning({ id: assistantThreads.id });
    if (created === undefined) throw new Error("The conversation was not returned");
    return created.id;
  }

  async findThread(id: string): Promise<(AssistantThreadRow & { messageCount: number; isAnswering: boolean }) | undefined> {
    const [thread] = await this.db.select().from(assistantThreads).where(this.isOwnThread(id));
    if (thread === undefined) return undefined;
    const [messages] = await this.db.select({
      messageCount: count(),
      isAnswering: sql<boolean>`coalesce(bool_or(${inArray(assistantMessages.status, UNFINISHED)}), false)`,
    }).from(assistantMessages).where(eq(assistantMessages.threadId, id));
    return { ...thread, ...messages! };
  }

  /** The caller chooses the ID, because the encryption ties the texts to it. Needs the lock. */
  async addQuestion(threadId: string, record: AssistantQuestionRecord): Promise<void> {
    const next = sql`(select coalesce(max(${assistantMessages.position}), 0) + 1 from ${assistantMessages} where ${assistantMessages.threadId} = ${threadId})`;
    await this.db.insert(assistantMessages).values({ ...record, userId: this.ownerUserId, threadId, position: next, createdAt: now });
    await this.db.update(assistantThreads).set({ lastAskedAt: now }).where(this.isOwnThread(threadId));
  }

  /** The one with the latest question first. */
  async listThreads({ after, limit }: { after?: AssistantThreadPosition | undefined; limit: number }): Promise<AssistantThreadListRow[]> {
    const counted = sql<number>`(select count(*) from ${assistantMessages} where ${assistantMessages.threadId} = ${assistantThreads.id})`.mapWith(Number);
    const rows = await this.db.select({ thread: assistantThreads, messageCount: counted, first: { id: assistantMessages.id, question: assistantMessages.question, keyVersion: assistantMessages.keyVersion } })
      .from(assistantThreads)
      .innerJoin(assistantMessages, and(eq(assistantMessages.threadId, assistantThreads.id), eq(assistantMessages.position, 1)))
      .where(and(
        eq(assistantThreads.userId, this.ownerUserId),
        after && sql`(${assistantThreads.lastAskedAt}, ${assistantThreads.id}) < (${after.lastAskedAt.toISOString()}::timestamptz, ${after.id}::uuid)`,
      ))
      .orderBy(desc(assistantThreads.lastAskedAt), desc(assistantThreads.id))
      .limit(limit);
    return rows.map(({ thread, ...rest }) => ({ ...thread, ...rest }));
  }

  /** A conversation with everything in it, as it was at one moment. */
  async getThread(id: string): Promise<{ thread: AssistantThreadRow; messages: AssistantMessageDetail[] } | undefined> {
    return readAtOneMoment(this.db, async (moment) => {
      const [thread] = await moment.select().from(assistantThreads).where(this.isOwnThread(id));
      return thread && { thread, messages: await new AssistantRepository(moment, this.ownerUserId).listMessages(eq(assistantMessages.threadId, id)) };
    });
  }

  async getMessage(id: string): Promise<AssistantMessageDetail | undefined> {
    return readAtOneMoment(this.db, async (moment) => (await new AssistantRepository(moment, this.ownerUserId).listMessages(eq(assistantMessages.id, id)))[0]);
  }

  /** The message as it is stored. */
  async findMessage(id: string): Promise<AssistantMessageRow | undefined> {
    const [row] = await this.db.select().from(assistantMessages).where(this.isOwnMessage(id));
    return row;
  }

  /** What was asked and answered before a message, the oldest first. Leaves out answers that the journal took part in. */
  async listEarlierAnswers({ threadId, position }: Pick<AssistantMessageRow, "threadId" | "position">, limit: number): Promise<AssistantMessageRow[]> {
    const rows = await this.db.select().from(assistantMessages)
      .where(and(
        eq(assistantMessages.threadId, threadId), eq(assistantMessages.userId, this.ownerUserId), sql`${assistantMessages.position} < ${position}`,
        eq(assistantMessages.status, "completed"), eq(assistantMessages.usesJournal, false),
      ))
      .orderBy(desc(assistantMessages.position))
      .limit(limit);
    return rows.reverse();
  }

  /**
   * Moves a message on and writes down that it did. Gives false once it is over
   * or gone, so that whoever still works on it stops.
   */
  async reportProgress(id: string, progress: AssistantProgress): Promise<boolean> {
    const status: AssistantMessageStatus = progress.type === "stage" ? "running" : progress.type === "retrying" ? "pending" : progress.type;
    const moved = await this.db.update(assistantMessages)
      .set({
        status,
        completedAt: UNFINISHED.includes(status) ? null : sql`now()`,
        failure: progress.type === "failed" ? progress.reason : null,
        ...(progress.type === "completed" ? { answer: progress.answer } : {}),
      })
      .where(and(this.isOwnMessage(id), inArray(assistantMessages.status, UNFINISHED)))
      .returning({ id: assistantMessages.id });
    if (moved.length === 0) return false;
    // The update above locks the message, so nobody else takes the same number.
    const [last] = await this.db.select({ sequence: sql<number>`coalesce(max(${assistantMessageEvents.sequence}), 0)`.mapWith(Number) }).from(assistantMessageEvents)
      .where(eq(assistantMessageEvents.messageId, id));
    await this.db.insert(assistantMessageEvents).values({
      messageId: id,
      sequence: last!.sequence + 1,
      type: progress.type,
      stage: "stage" in progress ? progress.stage : null,
      reason: "reason" in progress ? progress.reason : null,
      createdAt: sql`clock_timestamp()`,
    });
    return true;
  }

  /** Writes down what is about to leave Iuno. Gives false once the message is over or gone. */
  async saveSent(id: string, { sent, usesJournal }: Pick<AssistantMessageRow, "usesJournal"> & { sent: string }): Promise<boolean> {
    const saved = await this.db.update(assistantMessages).set({ sent, usesJournal })
      .where(and(this.isOwnMessage(id), inArray(assistantMessages.status, UNFINISHED)))
      .returning({ id: assistantMessages.id });
    return saved.length > 0;
  }

  async listEvents(messageId: string, after = 0): Promise<AssistantEventRow[]> {
    return this.db.select({
      messageId: assistantMessageEvents.messageId, sequence: assistantMessageEvents.sequence, type: assistantMessageEvents.type,
      stage: assistantMessageEvents.stage, reason: assistantMessageEvents.reason, createdAt: assistantMessageEvents.createdAt,
    }).from(assistantMessageEvents)
      .innerJoin(assistantMessages, eq(assistantMessages.id, assistantMessageEvents.messageId))
      .where(and(this.isOwnMessage(messageId), gt(assistantMessageEvents.sequence, after)))
      .orderBy(asc(assistantMessageEvents.sequence));
  }

  /** For good, with its messages. What they cost stays in the usage of the month. */
  async deleteThread(id: string): Promise<boolean> {
    const deleted = await this.db.delete(assistantThreads).where(this.isOwnThread(id)).returning({ id: assistantThreads.id });
    return deleted.length > 0;
  }

  private async listMessages(which: ReturnType<typeof eq>): Promise<AssistantMessageDetail[]> {
    const rows = await this.db.select({ message: assistantMessages, instrument: { id: instruments.id, name: instruments.name } }).from(assistantMessages)
      .leftJoin(instruments, eq(instruments.id, assistantMessages.instrumentId))
      .where(and(which, eq(assistantMessages.userId, this.ownerUserId)))
      .orderBy(asc(assistantMessages.position));
    if (rows.length === 0) return [];
    const events = await this.db.select().from(assistantMessageEvents)
      .where(inArray(assistantMessageEvents.messageId, rows.map(({ message }) => message.id)))
      .orderBy(asc(assistantMessageEvents.sequence));
    return rows.map(({ message, instrument }) => ({ ...message, instrument, events: events.filter(({ messageId }) => messageId === message.id) }));
  }

  private isOwnThread(id: string) {
    return and(eq(assistantThreads.id, id), eq(assistantThreads.userId, this.ownerUserId));
  }

  private isOwnMessage(id: string) {
    return and(eq(assistantMessages.id, id), eq(assistantMessages.userId, this.ownerUserId));
  }
}
