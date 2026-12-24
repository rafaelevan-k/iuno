import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { decisionLogs, recommendations } from "../schema/core.js";
import { withLockedUserTransaction } from "../transaction.js";
import { followDecision } from "./outcome-reviews.js";

export type DecisionRow = typeof decisionLogs.$inferSelect;
export type DecisionRecord = Pick<DecisionRow, "decision" | "actualAmount" | "reason" | "emotionTag" | "reviewOn" | "pausedUntil">;

/** The last one counts. */
export const lastDecisionFirst = [desc(decisionLogs.decidedAt), desc(decisionLogs.id)];

/** What a user decided about their recommendations. Nothing here is ever changed. */
export class DecisionRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  async findRecommendation(recommendationId: string): Promise<Pick<typeof recommendations.$inferSelect, "action" | "explanation"> | undefined> {
    const [row] = await this.db.select({ action: recommendations.action, explanation: recommendations.explanation }).from(recommendations)
      .where(and(eq(recommendations.id, recommendationId), eq(recommendations.userId, this.ownerUserId)));
    return row;
  }

  /** `recommendationId` must be one of this user's. */
  async add(recommendationId: string, record: DecisionRecord, { traceId }: { traceId: string }): Promise<DecisionRow> {
    // Reviews are planned while the journal is locked, and so is the one of a decision that is put off.
    return withLockedUserTransaction(this.db, { userId: this.ownerUserId, actorType: "user", traceId }, "journal", async (transaction) => {
      const [added] = await transaction.insert(decisionLogs)
        // Not the start of the transaction, so that the order is the one in which they were stored.
        .values({ ...record, recommendationId, userId: this.ownerUserId, decidedAt: sql`clock_timestamp()` })
        .returning();
      if (added === undefined) throw new Error("The decision was not returned");
      await followDecision(transaction, added);
      return added;
    });
  }

  /** The decision that counts for each recommendation that was accepted, if a feeling was given with it. */
  async listAcceptedWithEmotion(): Promise<{ recommendationId: string; emotion: string | null }[]> {
    const last = this.db.selectDistinctOn([decisionLogs.recommendationId], {
      recommendationId: decisionLogs.recommendationId, decision: decisionLogs.decision, emotion: decisionLogs.emotionTag,
    }).from(decisionLogs)
      .where(eq(decisionLogs.userId, this.ownerUserId))
      .orderBy(asc(decisionLogs.recommendationId), ...lastDecisionFirst)
      .as("last_decisions");
    return this.db.select({ recommendationId: last.recommendationId, emotion: last.emotion }).from(last)
      .where(and(eq(last.decision, "accept"), isNotNull(last.emotion)));
  }

  /** The newest first. */
  async list(recommendationId: string): Promise<DecisionRow[]> {
    return this.db.select().from(decisionLogs)
      .where(and(eq(decisionLogs.recommendationId, recommendationId), eq(decisionLogs.userId, this.ownerUserId)))
      .orderBy(...lastDecisionFirst);
  }
}
