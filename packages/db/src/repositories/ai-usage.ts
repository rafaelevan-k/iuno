import { and, count, desc, eq, gte, isNotNull, max, notInArray, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { aiUsageEvents, userSettings } from "../schema/core.js";
import { currentTraceId, withLockedUserTransaction } from "../transaction.js";

/** What a request to a model is for. */
export type AiSubject = { purpose: "recommendation" | "assistant"; id: string };
export type AiReservation = Pick<typeof aiUsageEvents.$inferInsert, "provider" | "model" | "promptVersion" | "reservedCost" | "idrPerUsd"> & { subject: { purpose: AiSubject["purpose"]; id: string | null } };

const SUBJECT_COLUMNS = { recommendation: aiUsageEvents.recommendationRequestId, assistant: aiUsageEvents.assistantMessageId } as const;

export type AiOutcome = {
  outcome: string;
  problems?: readonly string[];
  durationMs: number;
  /** Null when the provider did not tell; then what was reserved stays the cost. */
  cost: { idr: string; usd: string } | null;
  usage: { inputTokens: number; cachedInputTokens: number; cacheWriteTokens: number; outputTokens: number; reasoningTokens: number } | null;
};

export type AiMonth = { month: string; used: string; uncertain: string };
export type AiModelUsage = { provider: string; model: string; requests: number; failed: number; inputTokens: number; outputTokens: number; cost: string };

const charged = sql`coalesce(${aiUsageEvents.cost}, ${aiUsageEvents.reservedCost})`;
/** Months begin at midnight in Jakarta, whatever the time zone of the database is. */
const isThisMonth = sql`${aiUsageEvents.createdAt} >= date_trunc('month', now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta'`;

/** Removes what is older than each user wants to keep. */
export async function deleteOldAiUsage(db: IunoDatabase, defaultDays: number): Promise<number> {
  const kept = sql`coalesce((select (${userSettings.retentionDays} ->> 'aiUsageLogs')::integer from ${userSettings} where ${userSettings.userId} = ${aiUsageEvents.userId}), ${defaultDays}::integer)`;
  const deleted = await db.delete(aiUsageEvents).where(sql`${aiUsageEvents.createdAt} < now() - make_interval(days => ${kept})`).returning({ id: aiUsageEvents.id });
  return deleted.length;
}

/** What requests to models cost one user, and how they ended. */
export class AiUsageRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /**
   * Runs a check-then-reserve while no other request can reserve, so two at the
   * same time cannot both get the last of a budget. `work` also gets the
   * transaction, for whatever else has to be true at that moment.
   */
  withBudgetTransaction<Result>(context: { traceId: string }, work: (usage: AiUsageRepository, transaction: IunoDatabase) => Promise<Result>): Promise<Result> {
    return withLockedUserTransaction(this.db, { userId: this.ownerUserId, actorType: "worker", traceId: context.traceId }, "ai-usage", (transaction) =>
      work(new AiUsageRepository(transaction, this.ownerUserId), transaction));
  }

  async sumThisMonth(): Promise<AiMonth> {
    const [row] = await this.db.select({
      month: sql<string>`to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM')`,
      used: sql<string>`coalesce(sum(${charged}), 0)::text`,
      uncertain: sql<string>`coalesce(sum(${aiUsageEvents.reservedCost}) filter (where ${aiUsageEvents.cost} is null), 0)::text`,
    }).from(aiUsageEvents).where(and(this.isOwn(), isThisMonth));
    return row!;
  }

  /** The most expensive first. */
  async listModelsThisMonth(): Promise<AiModelUsage[]> {
    return this.db.select({
      provider: aiUsageEvents.provider,
      model: aiUsageEvents.model,
      requests: count(),
      failed: sql<number>`count(*) filter (where ${aiUsageEvents.outcome} not in ('succeeded', 'running'))`.mapWith(Number),
      inputTokens: sql<number>`coalesce(sum(${aiUsageEvents.inputTokens}), 0)`.mapWith(Number),
      outputTokens: sql<number>`coalesce(sum(${aiUsageEvents.outputTokens}), 0)`.mapWith(Number),
      cost: sql<string>`sum(${charged})::text`,
    }).from(aiUsageEvents).where(and(this.isOwn(), isThisMonth))
      .groupBy(aiUsageEvents.provider, aiUsageEvents.model)
      .orderBy(desc(sql`sum(${charged})`), aiUsageEvents.provider, aiUsageEvents.model);
  }

  /** Why requests since then gave nothing that could be used, the latest reason first. */
  async countFailuresSince(since: Date): Promise<{ code: string; count: number; latestAt: Date }[]> {
    const latestAt = max(aiUsageEvents.createdAt);
    const rows = await this.db.select({ code: aiUsageEvents.outcome, count: count(), latestAt }).from(aiUsageEvents)
      .where(and(this.isOwn(), gte(aiUsageEvents.createdAt, since), notInArray(aiUsageEvents.outcome, ["succeeded", "running", "cancelled"])))
      .groupBy(aiUsageEvents.outcome)
      .orderBy(desc(latestAt));
    return rows.map((row) => ({ ...row, latestAt: row.latestAt! }));
  }

  /** How the last request ended, leaving out what the user called off. */
  async findLastOutcome(): Promise<{ provider: string; outcome: string; at: Date } | undefined> {
    const [row] = await this.db.select({ provider: aiUsageEvents.provider, outcome: aiUsageEvents.outcome, at: aiUsageEvents.createdAt }).from(aiUsageEvents)
      .where(and(this.isOwn(), notInArray(aiUsageEvents.outcome, ["running", "cancelled"])))
      .orderBy(desc(aiUsageEvents.createdAt), desc(aiUsageEvents.id))
      .limit(1);
    return row;
  }

  /** What each of the latest answers of one kind by this model cost, all of its requests together. */
  async listCosts({ purpose, provider, model, limit }: { purpose: AiSubject["purpose"]; provider: string; model: string; limit: number }): Promise<string[]> {
    const subject = SUBJECT_COLUMNS[purpose];
    const rows = await this.db.select({ cost: sql<string>`sum(${charged})::text` }).from(aiUsageEvents)
      .where(and(this.isOwn(), eq(aiUsageEvents.purpose, purpose), eq(aiUsageEvents.provider, provider), eq(aiUsageEvents.model, model), isNotNull(subject)))
      .groupBy(subject)
      // Only those with an answer: a refused key costs nothing and says nothing.
      .having(sql`bool_or(${aiUsageEvents.inputTokens} is not null)`)
      .orderBy(desc(sql`max(${aiUsageEvents.createdAt})`))
      .limit(limit);
    return rows.map(({ cost }) => cost);
  }

  async countFor({ purpose, id }: AiSubject): Promise<number> {
    const [row] = await this.db.select({ requests: count() }).from(aiUsageEvents).where(and(this.isOwn(), eq(SUBJECT_COLUMNS[purpose], id)));
    return row!.requests;
  }

  async reserve({ subject: { purpose, id }, ...reservation }: AiReservation): Promise<string> {
    const [added] = await this.db.insert(aiUsageEvents)
      .values({ ...reservation, purpose, ...(purpose === "recommendation" ? { recommendationRequestId: id } : { assistantMessageId: id }), userId: this.ownerUserId, traceId: currentTraceId }).returning({ id: aiUsageEvents.id });
    if (added === undefined) throw new Error("The reservation was not returned");
    return added.id;
  }

  /** Replaces what was reserved by what it really cost. Only the first outcome counts. */
  async settle(id: string, { outcome, problems = [], durationMs, cost, usage }: AiOutcome): Promise<void> {
    await this.db.update(aiUsageEvents)
      .set({ outcome, problems: [...problems], durationMs, cost: cost?.idr ?? null, costUsd: cost?.usd ?? null, ...usage, completedAt: sql`clock_timestamp()` })
      .where(and(eq(aiUsageEvents.id, id), this.isOwn(), eq(aiUsageEvents.outcome, "running")));
  }

  private isOwn() {
    return eq(aiUsageEvents.userId, this.ownerUserId);
  }
}
