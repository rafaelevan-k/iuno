import { and, desc, eq, inArray } from "drizzle-orm";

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

  async findCurrent(indicator: string, asOf: string): Promise<IndicatorRow | undefined> {
    const [row] = await this.db
      .select()
      .from(indicatorValues)
      .where(and(eq(indicatorValues.indicator, indicator), eq(indicatorValues.asOf, asOf)))
      .orderBy(desc(indicatorValues.version))
      .limit(1);
    return row;
  }

  async add(record: IndicatorRecord): Promise<IndicatorRow> {
    const [row] = await this.db.insert(indicatorValues).values(record).returning();
    if (row === undefined) throw new Error("The stored value was not returned");
    return row;
  }
}
