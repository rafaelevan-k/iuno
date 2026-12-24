import { and, desc, eq, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { decisionLogs, recommendations } from "../schema/core.js";
import { withUserTransaction } from "../transaction.js";

export type DecisionRow = typeof decisionLogs.$inferSelect;
export type DecisionRecord = Pick<DecisionRow, "decision" | "actualAmount" | "reason" | "emotionTag" | "reviewOn">;

/** The last one counts. */
export const lastDecisionFirst = [desc(decisionLogs.decidedAt), desc(decisionLogs.id)];

/** What a user decided about their recommendations. Nothing here is ever changed. */
export class DecisionRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  async findAction(recommendationId: string): Promise<string | undefined> {
    const [row] = await this.db.select({ action: recommendations.action }).from(recommendations)
      .where(and(eq(recommendations.id, recommendationId), eq(recommendations.userId, this.ownerUserId)));
    return row?.action;
  }

  /** `recommendationId` must be one of this user's. */
  async add(recommendationId: string, record: DecisionRecord, { traceId }: { traceId: string }): Promise<DecisionRow> {
    return withUserTransaction(this.db, { userId: this.ownerUserId, actorType: "user", traceId }, async (transaction) => {
      const [added] = await transaction.insert(decisionLogs)
        // Not the start of the transaction, so that the order is the one in which they were stored.
        .values({ ...record, recommendationId, userId: this.ownerUserId, decidedAt: sql`clock_timestamp()` })
        .returning();
      if (added === undefined) throw new Error("The decision was not returned");
      return added;
    });
  }

  /** The newest first. */
  async list(recommendationId: string): Promise<DecisionRow[]> {
    return this.db.select().from(decisionLogs)
      .where(and(eq(decisionLogs.recommendationId, recommendationId), eq(decisionLogs.userId, this.ownerUserId)))
      .orderBy(...lastDecisionFirst);
  }
}
