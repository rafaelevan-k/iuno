import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { goals, transactions } from "../schema/core.js";
import { withLockedUserTransaction } from "../transaction.js";
import { findActiveCorporateActions } from "./corporate-action-queries.js";

export type GoalRow = typeof goals.$inferSelect;
export type GoalStatus = "active" | "paused" | "completed" | "archived";

export type GoalRecord = Pick<
  typeof goals.$inferInsert,
  "name" | "targetAmount" | "targetDate" | "priority" | "liquidityNeed" | "targetAllocation"
> & { status: Exclude<GoalStatus, "archived"> };

export type GoalTransactionRow = Pick<
  typeof transactions.$inferSelect,
  "id" | "type" | "instrumentId" | "quantity" | "grossAmount" | "feeAmount" | "taxAmount" | "cashAmount" | "occurredAt"
> & { goalId: string };

/** Place of a goal in the list, which is ordered by these three values. */
export type GoalPosition = { priority: number; targetDate: string; id: string };

export class GoalRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Runs a check-then-write while no other change to these goals can run. */
  withGoalTransaction<Result>(
    context: { traceId: string },
    work: (goals: GoalRepository) => Promise<Result>,
  ): Promise<Result> {
    return withLockedUserTransaction(
      this.db,
      { userId: this.ownerUserId, actorType: "user", traceId: context.traceId },
      "goals",
      (transaction) => work(new GoalRepository(transaction, this.ownerUserId)),
    );
  }

  /** Most important first, then the earliest date. Archived goals only on request, and every goal without a limit. */
  async list({ status, after, limit }: {
    status?: GoalStatus | undefined;
    after?: GoalPosition | undefined;
    limit?: number | undefined;
  }): Promise<GoalRow[]> {
    const query = this.db
      .select()
      .from(goals)
      .where(and(
        eq(goals.userId, this.ownerUserId),
        status === undefined ? ne(goals.status, "archived") : eq(goals.status, status),
        after === undefined
          ? undefined
          : sql`(${goals.priority}, ${goals.targetDate}, ${goals.id}) > (${after.priority}::smallint, ${after.targetDate}::date, ${after.id}::uuid)`,
      ))
      .orderBy(asc(goals.priority), asc(goals.targetDate), asc(goals.id));
    return limit === undefined ? query : query.limit(limit);
  }

  async get(id: string): Promise<GoalRow | undefined> {
    const [goal] = await this.db.select().from(goals).where(this.isOwn(id)).limit(1);
    return goal;
  }

  async create(record: GoalRecord): Promise<GoalRow> {
    const [created] = await this.db
      .insert(goals)
      .values({ ...record, userId: this.ownerUserId })
      .returning();
    if (created === undefined) throw new Error("The goal was not returned");
    return created;
  }

  /** Also brings an archived goal back. */
  async replace(id: string, record: GoalRecord): Promise<GoalRow | undefined> {
    const [updated] = await this.db
      .update(goals)
      .set({ ...record, archivedAt: null, version: sql`${goals.version} + 1` })
      .where(this.isOwn(id))
      .returning();
    return updated;
  }

  async archive(id: string): Promise<void> {
    await this.db
      .update(goals)
      .set({ status: "archived", archivedAt: sql`now()`, version: sql`${goals.version} + 1` })
      .where(and(this.isOwn(id), ne(goals.status, "archived")));
  }

  /** Every active transaction that is linked to one of the goals, oldest first. */
  async listLinkedTransactions(goalIds: string[]): Promise<GoalTransactionRow[]> {
    if (goalIds.length === 0) return [];
    const rows = await this.db
      .select({
        id: transactions.id,
        goalId: transactions.goalId,
        type: transactions.type,
        instrumentId: transactions.instrumentId,
        quantity: transactions.quantity,
        grossAmount: transactions.grossAmount,
        feeAmount: transactions.feeAmount,
        taxAmount: transactions.taxAmount,
        cashAmount: transactions.cashAmount,
        occurredAt: transactions.occurredAt,
      })
      .from(transactions)
      .where(and(
        eq(transactions.userId, this.ownerUserId),
        inArray(transactions.goalId, goalIds),
        isNull(transactions.voidedAt),
      ))
      .orderBy(asc(transactions.occurredAt), asc(transactions.createdAt), asc(transactions.id));
    return rows.flatMap((row) => row.goalId === null ? [] : [{ ...row, goalId: row.goalId }]);
  }

  /** Splits and the like of these instruments, or of every one. */
  listCorporateActions(instrumentIds?: string[]) {
    return findActiveCorporateActions(this.db, instrumentIds);
  }

  private isOwn(id: string) {
    return and(eq(goals.id, id), eq(goals.userId, this.ownerUserId));
  }
}
