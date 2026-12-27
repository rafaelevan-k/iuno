import { and, asc, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import {
  calculatedFacts,
  goals,
  instruments,
  marketSnapshots,
  recommendationAllocations,
  recommendationCandidates,
  recommendationFactLinks,
  recommendationJobEvents,
  recommendationRequests,
  recommendations,
  recommendationSnapshots,
} from "../schema/core.js";
import { readAtOneMoment, withUserTransaction } from "../transaction.js";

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
export type PersonalFactRecord = Pick<typeof calculatedFacts.$inferInsert, "instrumentId" | "marketSnapshotId" | "factType" | "subject" | "numericValue" | "textValue" | "unit" | "asOf" | "receivedAt" | "formulaVersion" | "snapshotVersion"> & { id: string };

export type RecommendationFactLink = Pick<typeof recommendationFactLinks.$inferInsert, "factId" | "contextType" | "contextKey">;

/** Everything that belongs to one recommendation. It is stored completely or not at all. */
export type RecommendationRecord = {
  recommendation: Omit<typeof recommendations.$inferInsert, "id" | "recommendationRequestId" | "userId" | "createdAt"> & { createdAt: Date };
  candidates: Omit<typeof recommendationCandidates.$inferInsert, "id" | "recommendationRequestId">[];
  allocations: Omit<typeof recommendationAllocations.$inferInsert, "recommendationId" | "createdAt">[];
  facts: PersonalFactRecord[];
  factLinks: RecommendationFactLink[];
};

export type RecommendationStage = "data" | "eligibility" | "scoring" | "allocation" | "explanation" | "validation";
export type RecommendationFailure = "timeout" | "error";
/** Something that happened to a request. It never says what the outcome may be. */
export type RecommendationProgress =
  | { type: "stage"; stage: RecommendationStage }
  | { type: "retrying" | "failed"; reason: RecommendationFailure }
  | { type: "completed" | "cancelled" };
export type RecommendationJobEventRow = { sequence: number; type: string; stage: string | null; reason: string | null; createdAt: Date; recommendationId: string | null };

const STATUS_OF_STAGE = {
  data: "evaluating", eligibility: "evaluating", scoring: "evaluating", allocation: "evaluating", explanation: "synthesizing", validation: "validating",
} as const satisfies Record<RecommendationStage, RecommendationRequestStatus>;
const UNFINISHED: RecommendationRequestStatus[] = ["pending", "evaluating", "synthesizing", "validating"];

type InstrumentLabel = { id: string; assetClass: string; symbol: string | null; name: string };

export type RecommendationFactRow = {
  id: string;
  instrumentId: string | null;
  factType: string;
  subject: string | null;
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
  /** What was known about each candidate at that moment, by its ID and without its metrics. */
  known: Record<string, unknown>;
};

export type RecommendationPosition = { createdAt: Date; id: string };
export type RecommendationListRow = Pick<RecommendationRow, "id" | "action" | "summary" | "confidence" | "investableCash" | "unallocatedCash" | "dataAsOfOldest" | "dataAsOfNewest" | "createdAt"> & { freshUntil: string | null; requestId: string; goalId: string | null; goalName: string | null; budgetAmount: string };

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

  /** A request and all of its events, as they were at one moment. */
  async findJob(id: string): Promise<{ request: RecommendationRequestRow; recommendationId: string | null; events: RecommendationJobEventRow[] } | undefined> {
    return readAtOneMoment(this.db, async (moment) => {
      const own = new RecommendationRepository(moment, this.ownerUserId);
      const found = await own.findRequest(id);
      if (found === undefined) return undefined;
      const { recommendationId, ...request } = found;
      return { request, recommendationId, events: await own.listEvents(id) };
    });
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

  /**
   * Call inside `withRequestTransaction`. Changes nothing, and answers false,
   * when the request is over: it was completed, failed, or cancelled before.
   */
  async reportProgress(id: string, progress: RecommendationProgress): Promise<boolean> {
    const status = progress.type === "stage" ? STATUS_OF_STAGE[progress.stage] : progress.type === "retrying" ? "pending" : progress.type;
    const moved = await this.db.update(recommendationRequests)
      .set({ status, completedAt: UNFINISHED.includes(status) ? null : sql`now()` })
      .where(and(this.isOwnRequest(id), inArray(recommendationRequests.status, UNFINISHED)))
      .returning({ id: recommendationRequests.id });
    if (moved.length === 0) return false;
    // The update above locks the request, so nobody else takes the same number.
    const [last] = await this.db.select({ sequence: sql<number>`coalesce(max(${recommendationJobEvents.sequence}), 0)`.mapWith(Number) }).from(recommendationJobEvents)
      .where(eq(recommendationJobEvents.recommendationRequestId, id));
    await this.db.insert(recommendationJobEvents).values({
      recommendationRequestId: id,
      sequence: last!.sequence + 1,
      type: progress.type,
      stage: "stage" in progress ? progress.stage : null,
      reason: "reason" in progress ? progress.reason : null,
      // Not the start of the transaction, which may have waited for another one.
      createdAt: sql`clock_timestamp()`,
    });
    return true;
  }

  /** What happened to a request after the event with number `after`, the oldest first. */
  async listEvents(requestId: string, after = 0): Promise<RecommendationJobEventRow[]> {
    return this.db.select({
      sequence: recommendationJobEvents.sequence, type: recommendationJobEvents.type, stage: recommendationJobEvents.stage, reason: recommendationJobEvents.reason,
      createdAt: recommendationJobEvents.createdAt, recommendationId: recommendations.id,
    }).from(recommendationJobEvents)
      .innerJoin(recommendationRequests, eq(recommendationRequests.id, recommendationJobEvents.recommendationRequestId))
      .leftJoin(recommendations, eq(recommendations.recommendationRequestId, recommendationRequests.id))
      .where(and(this.isOwnRequest(requestId), gt(recommendationJobEvents.sequence, after)))
      .orderBy(asc(recommendationJobEvents.sequence));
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

  /** Facts about instruments, which are the same for everybody. */
  async findInstrumentFacts(ids: readonly string[]): Promise<Pick<typeof calculatedFacts.$inferSelect, "id" | "factType" | "numericValue" | "unit" | "instrumentId" | "subject" | "asOf">[]> {
    if (ids.length === 0) return [];
    return this.db.select({ id: calculatedFacts.id, factType: calculatedFacts.factType, numericValue: calculatedFacts.numericValue, unit: calculatedFacts.unit, instrumentId: calculatedFacts.instrumentId, subject: calculatedFacts.subject, asOf: calculatedFacts.asOf })
      .from(calculatedFacts)
      .where(and(inArray(calculatedFacts.id, [...ids]), isNull(calculatedFacts.userId)));
  }

  /** Call inside `withRequestTransaction`, after the request was reported as completed. */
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
    const [candidates, allocations, facts, [snapshot]] = await Promise.all([
      this.db.select({ row: recommendationCandidates, instrument: label }).from(recommendationCandidates)
        .innerJoin(instruments, eq(instruments.id, recommendationCandidates.instrumentId))
        .where(eq(recommendationCandidates.recommendationRequestId, found.request.id))
        .orderBy(desc(recommendationCandidates.eligible), asc(instruments.assetClass), sql`${recommendationCandidates.totalScore} desc nulls last`, asc(instruments.name), asc(instruments.id)),
      this.db.select({ row: recommendationAllocations, instrument: label }).from(recommendationAllocations)
        .innerJoin(instruments, eq(instruments.id, recommendationAllocations.instrumentId))
        .where(eq(recommendationAllocations.recommendationId, id))
        .orderBy(desc(recommendationAllocations.amount), asc(instruments.id)),
      this.db.selectDistinct({
        id: calculatedFacts.id, instrumentId: calculatedFacts.instrumentId, factType: calculatedFacts.factType, subject: calculatedFacts.subject, numericValue: calculatedFacts.numericValue, textValue: calculatedFacts.textValue,
        unit: calculatedFacts.unit, asOf: calculatedFacts.asOf, receivedAt: calculatedFacts.receivedAt, formulaVersion: calculatedFacts.formulaVersion, source: marketSnapshots.source,
      }).from(recommendationFactLinks)
        .innerJoin(calculatedFacts, eq(calculatedFacts.id, recommendationFactLinks.factId))
        .leftJoin(marketSnapshots, eq(marketSnapshots.id, calculatedFacts.marketSnapshotId))
        .where(eq(recommendationFactLinks.recommendationId, id))
        .orderBy(asc(calculatedFacts.factType), asc(calculatedFacts.id)),
      this.db.select({ known: sql<Record<string, unknown> | null>`(select jsonb_object_agg(candidate ->> 'id', candidate - 'metrics') from jsonb_array_elements(${recommendationSnapshots.input} -> 'candidates') as candidate)` })
        .from(recommendationSnapshots)
        .where(eq(recommendationSnapshots.recommendationRequestId, found.request.id)),
    ]);
    const withLabel = <Row extends object>({ row, instrument }: { row: Row; instrument: InstrumentLabel }) => ({ ...row, instrument });
    return { ...found, candidates: candidates.map(withLabel), allocations: allocations.map(withLabel), facts, known: snapshot?.known ?? {} };
  }

  /** The newest first. */
  async list({ actions, after, limit }: { actions?: readonly string[] | undefined; after?: RecommendationPosition | undefined; limit: number }): Promise<RecommendationListRow[]> {
    return this.db.select({
      id: recommendations.id, requestId: recommendations.recommendationRequestId, action: recommendations.action, summary: recommendations.summary, confidence: recommendations.confidence,
      investableCash: recommendations.investableCash, unallocatedCash: recommendations.unallocatedCash, createdAt: recommendations.createdAt,
      dataAsOfOldest: recommendations.dataAsOfOldest, dataAsOfNewest: recommendations.dataAsOfNewest, freshUntil: sql<string | null>`${recommendations.explanation} ->> 'freshUntil'`,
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
