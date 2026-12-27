import { and, asc, desc, eq, isNull, lt, lte } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { financialProfiles } from "../schema/core.js";
import { readDatabaseClock, withLockedUserTransaction } from "../transaction.js";

export type FinancialProfileRow = typeof financialProfiles.$inferSelect;

export type FinancialProfileRecord = Omit<
  typeof financialProfiles.$inferInsert,
  "id" | "userId" | "version" | "effectiveTo" | "recordedAt"
>;

/**
 * Versions of one user's financial baseline. A version is only ever closed, by
 * the one that follows it; the database refuses any other change.
 */
export class FinancialProfileRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Runs a check-then-append while no other append for this user can run. */
  withAppendTransaction<Result>(
    context: { traceId: string },
    work: (profiles: FinancialProfileRepository) => Promise<Result>,
  ): Promise<Result> {
    return withLockedUserTransaction(
      this.db,
      { userId: this.ownerUserId, actorType: "user", traceId: context.traceId },
      "financial-profile",
      (transaction) => work(new FinancialProfileRepository(transaction, this.ownerUserId)),
    );
  }

  readClock(): Promise<Date> {
    return readDatabaseClock(this.db);
  }

  async find(id: string): Promise<FinancialProfileRow | undefined> {
    const [row] = await this.db.select().from(financialProfiles).where(and(eq(financialProfiles.id, id), eq(financialProfiles.userId, this.ownerUserId))).limit(1);
    return row;
  }

  async getLatest(): Promise<FinancialProfileRow | undefined> {
    const [latest] = await this.db
      .select()
      .from(financialProfiles)
      .where(and(
        eq(financialProfiles.userId, this.ownerUserId),
        isNull(financialProfiles.effectiveTo),
      ))
      .limit(1);
    return latest;
  }

  async getFirst(): Promise<FinancialProfileRow | undefined> {
    const [first] = await this.db
      .select()
      .from(financialProfiles)
      .where(eq(financialProfiles.userId, this.ownerUserId))
      .orderBy(asc(financialProfiles.version))
      .limit(1);
    return first;
  }

  /**
   * The version in effect at `at`. A version can be recorded later than it took
   * effect, so pass `knownAt` to get what was known then instead of now.
   */
  async findEffective(
    at: Date,
    knownAt?: Date,
  ): Promise<FinancialProfileRow | undefined> {
    const [effective] = await this.db
      .select()
      .from(financialProfiles)
      .where(and(
        eq(financialProfiles.userId, this.ownerUserId),
        lte(financialProfiles.effectiveFrom, at),
        knownAt && lte(financialProfiles.recordedAt, knownAt),
      ))
      // Later versions always start later, so the highest one applies.
      .orderBy(desc(financialProfiles.version))
      .limit(1);
    return effective;
  }

  /** The versions that had taken effect at `at`. The first one was in effect then, as far as is known now. */
  async listEffective(at: Date): Promise<FinancialProfileRow[]> {
    return this.db
      .select()
      .from(financialProfiles)
      .where(and(eq(financialProfiles.userId, this.ownerUserId), lte(financialProfiles.effectiveFrom, at)))
      .orderBy(desc(financialProfiles.version));
  }

  /** Newest first. */
  async list(options: {
    beforeVersion?: number | undefined;
    limit: number;
  }): Promise<FinancialProfileRow[]> {
    return this.db
      .select()
      .from(financialProfiles)
      .where(and(
        eq(financialProfiles.userId, this.ownerUserId),
        options.beforeVersion === undefined
          ? undefined
          : lt(financialProfiles.version, options.beforeVersion),
      ))
      .orderBy(desc(financialProfiles.version))
      .limit(options.limit);
  }

  /** Call inside `withAppendTransaction`, with the latest version read there. */
  async append(
    record: FinancialProfileRecord,
    latest: FinancialProfileRow | undefined,
    recordedAt: Date,
  ): Promise<FinancialProfileRow> {
    if (latest !== undefined) {
      await this.db
        .update(financialProfiles)
        .set({ effectiveTo: record.effectiveFrom })
        .where(and(
          eq(financialProfiles.id, latest.id),
          eq(financialProfiles.userId, this.ownerUserId),
        ));
    }
    const [created] = await this.db
      .insert(financialProfiles)
      .values({
        ...record,
        userId: this.ownerUserId,
        version: (latest?.version ?? 0) + 1,
        recordedAt,
      })
      .returning();
    if (created === undefined) throw new Error("The financial profile was not returned");
    return created;
  }
}
