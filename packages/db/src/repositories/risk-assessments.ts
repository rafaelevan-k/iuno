import { and, desc, eq, isNull, lt, lte } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { riskAssessments } from "../schema/core.js";
import { readDatabaseClock, withLockedUserTransaction } from "../transaction.js";

export type RiskAssessmentRow = typeof riskAssessments.$inferSelect;

export type RiskAssessmentRecord = Omit<
  typeof riskAssessments.$inferInsert,
  "id" | "userId" | "version" | "effectiveTo" | "recordedAt"
>;

/** Versions of one user's risk assessment, kept like `FinancialProfileRepository`. */
export class RiskAssessmentRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Runs a check-then-append while no other append for this user can run. */
  withAppendTransaction<Result>(
    context: { traceId: string },
    work: (assessments: RiskAssessmentRepository) => Promise<Result>,
  ): Promise<Result> {
    return withLockedUserTransaction(
      this.db,
      { userId: this.ownerUserId, actorType: "user", traceId: context.traceId },
      "risk-assessment",
      (transaction) => work(new RiskAssessmentRepository(transaction, this.ownerUserId)),
    );
  }

  readClock(): Promise<Date> {
    return readDatabaseClock(this.db);
  }

  async find(id: string): Promise<RiskAssessmentRow | undefined> {
    const [row] = await this.db.select().from(riskAssessments).where(and(eq(riskAssessments.id, id), eq(riskAssessments.userId, this.ownerUserId))).limit(1);
    return row;
  }

  async getLatest(): Promise<RiskAssessmentRow | undefined> {
    const [latest] = await this.db
      .select()
      .from(riskAssessments)
      .where(and(
        eq(riskAssessments.userId, this.ownerUserId),
        isNull(riskAssessments.effectiveTo),
      ))
      .limit(1);
    return latest;
  }

  /** The version in effect at `at`. */
  async findEffective(at: Date): Promise<RiskAssessmentRow | undefined> {
    const [effective] = await this.db
      .select()
      .from(riskAssessments)
      .where(and(eq(riskAssessments.userId, this.ownerUserId), lte(riskAssessments.effectiveFrom, at)))
      // Later versions always start later, so the highest one applies.
      .orderBy(desc(riskAssessments.version))
      .limit(1);
    return effective;
  }

  /** Newest first. */
  async list(options: {
    beforeVersion?: number | undefined;
    limit: number;
  }): Promise<RiskAssessmentRow[]> {
    return this.db
      .select()
      .from(riskAssessments)
      .where(and(
        eq(riskAssessments.userId, this.ownerUserId),
        options.beforeVersion === undefined
          ? undefined
          : lt(riskAssessments.version, options.beforeVersion),
      ))
      .orderBy(desc(riskAssessments.version))
      .limit(options.limit);
  }

  /** Call inside `withAppendTransaction`, with the latest version read there. */
  async append(
    record: RiskAssessmentRecord,
    latest: RiskAssessmentRow | undefined,
    recordedAt: Date,
  ): Promise<RiskAssessmentRow> {
    if (latest !== undefined) {
      await this.db
        .update(riskAssessments)
        .set({ effectiveTo: record.effectiveFrom })
        .where(and(
          eq(riskAssessments.id, latest.id),
          eq(riskAssessments.userId, this.ownerUserId),
        ));
    }
    const [created] = await this.db
      .insert(riskAssessments)
      .values({
        ...record,
        userId: this.ownerUserId,
        version: (latest?.version ?? 0) + 1,
        recordedAt,
      })
      .returning();
    if (created === undefined) throw new Error("The risk assessment was not returned");
    return created;
  }
}
