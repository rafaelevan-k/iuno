import { and, desc, inArray } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { indicatorValues } from "../schema/core.js";
import { withLockedUserTransaction } from "../transaction.js";

export type IndicatorRow = typeof indicatorValues.$inferSelect;
export type IndicatorRecord = Pick<IndicatorRow, "indicator" | "asOf" | "value" | "source" | "version">;

export class IndicatorRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  withIndicatorTransaction<Result>(context: { traceId: string }, work: (indicators: IndicatorRepository) => Promise<Result>): Promise<Result> {
    return withLockedUserTransaction(
      this.db,
      { userId: this.ownerUserId, actorType: "user", traceId: context.traceId },
      "ledger",
      (transaction) => work(new IndicatorRepository(transaction, this.ownerUserId)),
    );
  }

  /** The value that counts for each day, the latest day first. */
  async listCurrent(indicators: string[], limit = 1_000): Promise<IndicatorRow[]> {
    if (indicators.length === 0) return [];
    return this.db
      .selectDistinctOn([indicatorValues.indicator, indicatorValues.asOf])
      .from(indicatorValues)
      .where(inArray(indicatorValues.indicator, indicators))
      .orderBy(indicatorValues.indicator, desc(indicatorValues.asOf), desc(indicatorValues.version))
      .limit(limit);
  }

  async listLatest(): Promise<IndicatorRow[]> {
    return this.db
      .selectDistinctOn([indicatorValues.indicator])
      .from(indicatorValues)
      .orderBy(indicatorValues.indicator, desc(indicatorValues.asOf), desc(indicatorValues.version));
  }

  /** The value that counts, for each of these indicators on each of these days. */
  async findCurrent(indicators: string[], days: string[]): Promise<IndicatorRow[]> {
    if (indicators.length === 0 || days.length === 0) return [];
    return this.db
      .selectDistinctOn([indicatorValues.indicator, indicatorValues.asOf])
      .from(indicatorValues)
      .where(and(inArray(indicatorValues.indicator, indicators), inArray(indicatorValues.asOf, days)))
      .orderBy(indicatorValues.indicator, indicatorValues.asOf, desc(indicatorValues.version));
  }

  /** Gives them back in no particular order. */
  async add(records: IndicatorRecord[]): Promise<IndicatorRow[]> {
    return records.length === 0 ? [] : this.db.insert(indicatorValues).values(records).returning();
  }
}
