import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import {
  calculatedFacts,
  goals,
  instruments,
  marketSnapshots,
  recommendationAllocations,
  recommendationCandidates,
  recommendationFactLinks,
  recommendationRequests,
  recommendations,
  recommendationSnapshots,
} from "../schema/core.js";
import { withUserTransaction } from "../transaction.js";

export type RecommendationRequestRow = typeof recommendationRequests.$inferSelect;
export type RecommendationRequestStatus = "pending" | "evaluating" | "synthesizing" | "validating" | "completed" | "failed" | "cancelled";
export type RecommendationRequestRecord = Pick<
  typeof recommendationRequests.$inferInsert,
  "goalId" | "financialProfileId" | "riskAssessmentId" | "budgetAmount" | "confirmedFreeCash" | "horizonMonths" | "constraints" | "idempotencyKey"
>;

export type RecommendationSnapshotRow = Pick<typeof recommendationSnapshots.$inferSelect, "version" | "input" | "fingerprint">;

export type RecommendationRow = typeof recommendations.$inferSelect;
export type RecommendationCandidateRow = typeof recommendationCandidates.$inferSelect;
export type RecommendationAllocationRow = typeof recommendationAllocations.$inferSelect;

/** Something that was worked out for this user, under an ID that the explanation refers to. */
export type PersonalFactRecord = Pick<typeof calculatedFacts.$inferInsert, "instrumentId" | "marketSnapshotId" | "factType" | "numericValue" | "textValue" | "unit" | "asOf" | "receivedAt" | "formulaVersion" | "snapshotVersion"> & { id: string };

export type RecommendationFactLink = Pick<typeof recommendationFactLinks.$inferInsert, "factId" | "contextType" | "contextKey">;

/** Everything that belongs to one recommendation. It is stored completely or not at all. */
export type RecommendationRecord = {
  recommendation: Omit<typeof recommendations.$inferInsert, "id" | "recommendationRequestId" | "userId" | "createdAt"> & { createdAt: Date };
  candidates: Omit<typeof recommendationCandidates.$inferInsert, "id" | "recommendationRequestId">[];
  allocations: Omit<typeof recommendationAllocations.$inferInsert, "recommendationId" | "createdAt">[];
  facts: PersonalFactRecord[];
  factLinks: RecommendationFactLink[];
};

type InstrumentLabel = { id: string; assetClass: string; symbol: string | null; name: string };

export type RecommendationFactRow = {
  id: string;
  instrumentId: string | null;
  factType: string;
  numericValue: string | null;
  textValue: string | null;
  unit: string | null;
  asOf: Date;
  receivedAt: Date;
  formulaVersion: string;
  /** Where the price came from that it follows from; null when it follows from no price. */
  source: string | null;
};

export type RecommendationDetailRow = {
  recommendation: RecommendationRow;
  request: RecommendationRequestRow;
  goalName: string | null;
  candidates: (RecommendationCandidateRow & { instrument: InstrumentLabel })[];
  allocations: (RecommendationAllocationRow & { instrument: InstrumentLabel })[];
  facts: RecommendationFactRow[];
};

export type RecommendationPosition = { createdAt: Date; id: string };
export type RecommendationListRow = Pick<RecommendationRow, "id" | "action" | "summary" | "confidence" | "investableCash" | "unallocatedCash" | "createdAt"> & { requestId: string; goalId: string | null; goalName: string | null; budgetAmount: string };

/** PostgreSQL takes at most 65,535 parameters per statement, and a candidate has thirteen. */
const INSERT_SIZE = 1_000;
const chunksOf = <Item>(items: readonly Item[]) => Array.from({ length: Math.ceil(items.length / INSERT_SIZE) }, (_item, index) => items.slice(index * INSERT_SIZE, (index + 1) * INSERT_SIZE));

const label = { id: instruments.id, assetClass: instruments.assetClass, symbol: instruments.symbol, name: instruments.name };

/** Requests for a recommendation, what they were judged with, and what came of them. */
export class RecommendationRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  withRequestTransaction<Result>(context: { traceId: string; actorType: "user" | "worker" }, work: (recommendations: RecommendationRepository) => Promise<Result>): Promise<Result> {
    return withUserTransaction(this.db, { userId: this.ownerUserId, ...context }, (transaction) => work(new RecommendationRepository(transaction, this.ownerUserId)));
  }

  async findRequest(id: string): Promise<(RecommendationRequestRow & { recommendationId: string | null }) | undefined> {
    const [row] = await this.db.select({ request: recommendationRequests, recommendationId: recommendations.id }).from(recommendationRequests)
      .leftJoin(recommendations, eq(recommendations.recommendationRequestId, recommendationRequests.id))
      .where(this.isOwnRequest(id))
      .limit(1);
    return row && { ...row.request, recommendationId: row.recommendationId };
  }

  /** Gives the request that was stored before under the same key, or stores this one. */
  async addRequest(record: RecommendationRequestRecord): Promise<RecommendationRequestRow> {
    const [added] = await this.db.insert(recommendationRequests).values({ ...record, userId: this.ownerUserId })
      .onConflictDoNothing({ target: [recommendationRequests.userId, recommendationRequests.idempotencyKey] })
      .returning();
    if (added !== undefined) return added;
    const [existing] = await this.db.select().from(recommendationRequests)
      .where(and(eq(recommendationRequests.userId, this.ownerUserId), eq(recommendationRequests.idempotencyKey, record.idempotencyKey)));
    if (existing === undefined) throw new Error("The request was neither added nor found");
    return existing;
  }

  /** Changes nothing, and answers false, unless the request is in one of the states `from`. */
  async moveRequest(id: string, from: readonly RecommendationRequestStatus[], to: RecommendationRequestStatus): Promise<boolean> {
    const isOver = to === "completed" || to === "failed" || to === "cancelled";
    const moved = await this.db.update(recommendationRequests)
      .set({ status: to, completedAt: isOver ? sql`now()` : null })
      .where(and(this.isOwnRequest(id), inArray(recommendationRequests.status, [...from])))
      .returning({ id: recommendationRequests.id });
    return moved.length > 0;
  }

  async findSnapshot(requestId: string): Promise<RecommendationSnapshotRow | undefined> {
    const [row] = await this.db
      .select({ version: recommendationSnapshots.version, input: recommendationSnapshots.input, fingerprint: recommendationSnapshots.fingerprint })
      .from(recommendationSnapshots)
      .innerJoin(recommendationRequests, eq(recommendationRequests.id, recommendationSnapshots.recommendationRequestId))
      .where(this.isOwnRequest(requestId));
    return row;
  }

  /** A request keeps the first snapshot it gets; that one is returned. */
  async freeze(requestId: string, snapshot: RecommendationSnapshotRow): Promise<RecommendationSnapshotRow> {
    await this.db.insert(recommendationSnapshots).values({ recommendationRequestId: requestId, ...snapshot }).onConflictDoNothing();
    const stored = await this.findSnapshot(requestId);
    if (stored === undefined) throw new Error("The snapshot was neither added nor found");
    return stored;
  }

  /** Call inside `withRequestTransaction`, after the request was moved to completed. */
  async publish(requestId: string, { recommendation, candidates, allocations, facts, factLinks }: RecommendationRecord): Promise<string> {
    const [added] = await this.db.insert(recommendations)
      .values({ ...recommendation, recommendationRequestId: requestId, userId: this.ownerUserId })
      .returning({ id: recommendations.id });
    if (added === undefined) throw new Error("The recommendation was not returned");
    const recommendationId = added.id;
    for (const chunk of chunksOf(candidates)) await this.db.insert(recommendationCandidates).values(chunk.map((candidate) => ({ ...candidate, recommendationRequestId: requestId })));
    for (const chunk of chunksOf(allocations)) await this.db.insert(recommendationAllocations).values(chunk.map((allocation) => ({ ...allocation, recommendationId })));
    for (const chunk of chunksOf(facts)) await this.db.insert(calculatedFacts).values(chunk.map((fact) => ({ ...fact, userId: this.ownerUserId })));
    for (const chunk of chunksOf(factLinks)) await this.db.insert(recommendationFactLinks).values(chunk.map((link) => ({ ...link, recommendationId })));
    return recommendationId;
  }

  async get(id: string): Promise<RecommendationDetailRow | undefined> {
    const [found] = await this.db.select({ recommendation: recommendations, request: recommendationRequests, goalName: goals.name })
      .from(recommendations)
      .innerJoin(recommendationRequests, eq(recommendationRequests.id, recommendations.recommendationRequestId))
      .leftJoin(goals, eq(goals.id, recommendationRequests.goalId))
      .where(and(eq(recommendations.id, id), eq(recommendations.userId, this.ownerUserId)))
      .limit(1);
    if (found === undefined) return undefined;
    const [candidates, allocations, facts] = await Promise.all([
      this.db.select({ row: recommendationCandidates, instrument: label }).from(recommendationCandidates)
        .innerJoin(instruments, eq(instruments.id, recommendationCandidates.instrumentId))
        .where(eq(recommendationCandidates.recommendationRequestId, found.request.id))
        .orderBy(desc(recommendationCandidates.eligible), asc(instruments.assetClass), sql`${recommendationCandidates.totalScore} desc nulls last`, asc(instruments.name), asc(instruments.id)),
      this.db.select({ row: recommendationAllocations, instrument: label }).from(recommendationAllocations)
        .innerJoin(instruments, eq(instruments.id, recommendationAllocations.instrumentId))
        .where(eq(recommendationAllocations.recommendationId, id))
        .orderBy(desc(recommendationAllocations.amount), asc(instruments.id)),
      this.db.selectDistinct({
        id: calculatedFacts.id, instrumentId: calculatedFacts.instrumentId, factType: calculatedFacts.factType, numericValue: calculatedFacts.numericValue, textValue: calculatedFacts.textValue,
        unit: calculatedFacts.unit, asOf: calculatedFacts.asOf, receivedAt: calculatedFacts.receivedAt, formulaVersion: calculatedFacts.formulaVersion, source: marketSnapshots.source,
      }).from(recommendationFactLinks)
        .innerJoin(calculatedFacts, eq(calculatedFacts.id, recommendationFactLinks.factId))
        .leftJoin(marketSnapshots, eq(marketSnapshots.id, calculatedFacts.marketSnapshotId))
        .where(eq(recommendationFactLinks.recommendationId, id))
        .orderBy(asc(calculatedFacts.factType), asc(calculatedFacts.id)),
    ]);
    const withLabel = <Row extends object>({ row, instrument }: { row: Row; instrument: InstrumentLabel }) => ({ ...row, instrument });
    return { ...found, candidates: candidates.map(withLabel), allocations: allocations.map(withLabel), facts };
  }

  /** The newest first. */
  async list({ actions, after, limit }: { actions?: readonly string[] | undefined; after?: RecommendationPosition | undefined; limit: number }): Promise<RecommendationListRow[]> {
    return this.db.select({
      id: recommendations.id, requestId: recommendations.recommendationRequestId, action: recommendations.action, summary: recommendations.summary, confidence: recommendations.confidence,
      investableCash: recommendations.investableCash, unallocatedCash: recommendations.unallocatedCash, createdAt: recommendations.createdAt,
      goalId: recommendationRequests.goalId, goalName: goals.name, budgetAmount: recommendationRequests.budgetAmount,
    }).from(recommendations)
      .innerJoin(recommendationRequests, eq(recommendationRequests.id, recommendations.recommendationRequestId))
      .leftJoin(goals, eq(goals.id, recommendationRequests.goalId))
      .where(and(
        eq(recommendations.userId, this.ownerUserId),
        actions && inArray(recommendations.action, [...actions]),
        after && sql`(${recommendations.createdAt}, ${recommendations.id}) < (${after.createdAt.toISOString()}::timestamptz, ${after.id}::uuid)`,
      ))
      .orderBy(desc(recommendations.createdAt), desc(recommendations.id))
      .limit(limit);
  }

  private isOwnRequest(id: string) {
    return and(eq(recommendationRequests.id, id), eq(recommendationRequests.userId, this.ownerUserId));
  }
}
