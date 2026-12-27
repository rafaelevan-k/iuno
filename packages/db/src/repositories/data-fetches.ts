import { and, count, desc, eq, gte, ne, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { dataFetches, instruments, marketSnapshots } from "../schema/core.js";

export type DataFetchRecord = {
  provider: string;
  instrumentId: string | null;
  outcome: "stored" | "unchanged" | "held" | "failed";
  reason: string | null;
  rawPayload: unknown;
};

export type ProviderStateRow = {
  provider: string;
  lastSuccessAt: Date | null;
  lastFailureAt: Date | null;
  lastFailure: string | null;
  /** How often it failed since it last answered. */
  failuresInARow: number;
};

export type HeldFetchRow = { instrumentId: string; instrumentName: string; provider: string; reason: string; receivedAt: Date };

/** What came from sources that are asked automatically. Shared by everyone. */
export class DataFetchRepository {
  constructor(private readonly db: IunoDatabase) {}

  async add(records: DataFetchRecord[]): Promise<void> {
    if (records.length > 0) await this.db.insert(dataFetches).values(records);
  }

  /** How often a source was asked since then. A restart does not reset this. */
  async countSince(provider: string, since: Date): Promise<number> {
    return this.db.$count(dataFetches, and(eq(dataFetches.provider, provider), gte(dataFetches.receivedAt, since)));
  }

  /** Instruments about which a source has answered since then, whatever it said. */
  async listAnsweredSince(provider: string, since: Date): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ id: dataFetches.instrumentId })
      .from(dataFetches)
      .where(and(eq(dataFetches.provider, provider), ne(dataFetches.outcome, "failed"), gte(dataFetches.receivedAt, since)));
    return rows.flatMap(({ id }) => (id === null ? [] : [id]));
  }

  /** What came of asking each source since then. */
  async countOutcomesSince(since: Date): Promise<{ provider: string; outcome: string; count: number }[]> {
    return this.db
      .select({ provider: dataFetches.provider, outcome: dataFetches.outcome, count: count() })
      .from(dataFetches)
      .where(gte(dataFetches.receivedAt, since))
      .groupBy(dataFetches.provider, dataFetches.outcome);
  }

  async listProviderStates(): Promise<ProviderStateRow[]> {
    const failed = sql`${dataFetches.outcome} = 'failed'`;
    const answered = this.db.$with("answered").as(
      this.db
        .select({ provider: dataFetches.provider, at: sql<Date | null>`max(${dataFetches.receivedAt}) filter (where not ${failed})`.as("at") })
        .from(dataFetches)
        .groupBy(dataFetches.provider),
    );
    const rows = await this.db
      .with(answered)
      .select({
        provider: dataFetches.provider,
        lastSuccessAt: sql<string | null>`max(${answered.at})`,
        lastFailureAt: sql<string | null>`max(${dataFetches.receivedAt}) filter (where ${failed})`,
        lastFailure: sql<string | null>`(array_agg(${dataFetches.reason} order by ${dataFetches.receivedAt} desc) filter (where ${failed}))[1]`,
        failuresInARow: sql<number>`(count(*) filter (where ${failed} and (${answered.at} is null or ${dataFetches.receivedAt} > ${answered.at})))::integer`,
      })
      .from(dataFetches)
      .innerJoin(answered, eq(answered.provider, dataFetches.provider))
      .groupBy(dataFetches.provider)
      .orderBy(dataFetches.provider);
    const toDate = (value: string | Date | null) => (value === null ? null : new Date(value));
    return rows.map((row) => ({ ...row, lastSuccessAt: toDate(row.lastSuccessAt), lastFailureAt: toDate(row.lastFailureAt) }));
  }

  /** Instruments whose newest answer was not used, until somebody records a price. */
  async listHeld(limit = 100): Promise<HeldFetchRow[]> {
    const newest = this.db.$with("newest").as(
      this.db
        .selectDistinctOn([dataFetches.instrumentId], {
          instrumentId: dataFetches.instrumentId, provider: dataFetches.provider, outcome: dataFetches.outcome, reason: dataFetches.reason, receivedAt: dataFetches.receivedAt,
        })
        .from(dataFetches)
        .where(and(sql`${dataFetches.instrumentId} is not null`, sql`${dataFetches.outcome} <> 'failed'`))
        .orderBy(dataFetches.instrumentId, desc(dataFetches.receivedAt), desc(dataFetches.id)),
    );
    const rows = await this.db
      .with(newest)
      .select({ instrumentId: instruments.id, instrumentName: instruments.name, provider: newest.provider, reason: newest.reason, receivedAt: newest.receivedAt })
      .from(newest)
      .innerJoin(instruments, eq(instruments.id, newest.instrumentId))
      .where(and(
        eq(newest.outcome, "held"),
        sql`not exists (select 1 from ${marketSnapshots} as recorded where recorded.instrument_id = ${newest.instrumentId} and recorded.received_at > ${newest.receivedAt})`,
      ))
      .orderBy(desc(newest.receivedAt))
      .limit(limit);
    return rows.map((row) => ({ ...row, reason: row.reason ?? "" }));
  }
}

/** Prices that were used keep their raw data themselves. */
export async function deleteOldDataFetches(db: IunoDatabase): Promise<number> {
  const deleted = await db.delete(dataFetches).where(sql`${dataFetches.receivedAt} < now() - interval '90 days'`).returning({ id: dataFetches.id });
  return deleted.length;
}
