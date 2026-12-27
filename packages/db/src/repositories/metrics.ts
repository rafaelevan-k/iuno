import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { IunoDatabase } from "../client.js";
import { calculatedFacts, instruments } from "../schema/core.js";
import { findActiveCorporateActions } from "./corporate-action-queries.js";
import { findPrices } from "./prices.js";

export type InstrumentFactRow = {
  instrumentId: string;
  /** The newest price that it follows from; null when it follows from no price. */
  marketSnapshotId: string | null;
  factType: string;
  numericValue: string;
  unit: string;
  asOf: Date;
  receivedAt: Date;
  formulaVersion: string;
  /** The same for the same inputs, and different for any other. */
  snapshotVersion: string;
};

/** Facts about instruments. They are the same for everybody, so there is no owner. */
export class MetricRepository {
  constructor(private readonly db: IunoDatabase) {}

  async listInstrumentIds(): Promise<string[]> {
    const rows = await this.db.select({ id: instruments.id }).from(instruments)
      .where(and(isNull(instruments.mergedIntoId), ne(instruments.assetClass, "cash")))
      .orderBy(asc(instruments.createdAt), asc(instruments.id));
    return rows.map(({ id }) => id);
  }

  /** An instrument that was merged answers as the one that replaced it. */
  async listInstruments(ids: readonly string[]) {
    if (ids.length === 0) return [];
    const asked = alias(instruments, "asked");
    return this.db.select({ askedId: asked.id, instrument: instruments }).from(asked)
      .innerJoin(instruments, eq(instruments.id, sql`coalesce(${asked.mergedIntoId}, ${asked.id})`))
      .where(inArray(asked.id, [...ids]));
  }

  /** Per instrument with a benchmark: the other instrument that has it as its code or, failing that, as its name. */
  async findBenchmarks(wanted: readonly { instrumentId: string; benchmark: string }[]): Promise<Map<string, string>> {
    if (wanted.length === 0) return new Map();
    const names = sql.join([...new Set(wanted.map(({ benchmark }) => benchmark))].map((name) => sql`(${name}::text)`), sql`, `);
    const name = sql<string>`wanted.name`;
    const hasCode = sql`lower(${instruments.symbol}) = lower(${name})`;
    const found = await this.db.select({ name, id: instruments.id }).from(instruments)
      .innerJoin(sql`(values ${names}) as wanted (name)`, sql`(${hasCode} or lower(${instruments.name}) = lower(${name}))`)
      .where(isNull(instruments.mergedIntoId))
      .orderBy(sql`coalesce(${hasCode}, false) desc`, asc(instruments.createdAt), asc(instruments.id));
    return new Map(wanted.flatMap(({ instrumentId, benchmark }) => {
      const match = found.find((row) => row.name === benchmark && row.id !== instrumentId);
      return match === undefined ? [] : [[instrumentId, match.id] as const];
    }));
  }

  listPrices(instrumentIds: string[]) {
    return findPrices(this.db, instrumentIds);
  }

  listCorporateActions(instrumentIds: string[]) {
    return findActiveCorporateActions(this.db, instrumentIds);
  }

  /** Stores what is new and gives the ID of every fact, in the same order. */
  async ensureFacts(facts: readonly InstrumentFactRow[]): Promise<string[]> {
    if (facts.length === 0) return [];
    const keyOf = (fact: Pick<InstrumentFactRow, "instrumentId" | "factType" | "formulaVersion" | "snapshotVersion">) =>
      JSON.stringify([fact.instrumentId, fact.factType, fact.formulaVersion, fact.snapshotVersion]);
    const findStored = async () => new Map((await this.db
      .select({
        id: calculatedFacts.id,
        instrumentId: sql<string>`${calculatedFacts.instrumentId}`,
        factType: calculatedFacts.factType,
        formulaVersion: calculatedFacts.formulaVersion,
        snapshotVersion: calculatedFacts.snapshotVersion,
      })
      .from(calculatedFacts)
      .where(and(
        isNull(calculatedFacts.userId),
        inArray(calculatedFacts.instrumentId, [...new Set(facts.map(({ instrumentId }) => instrumentId))]),
        inArray(calculatedFacts.snapshotVersion, [...new Set(facts.map(({ snapshotVersion }) => snapshotVersion))]),
      ))).map((row) => [keyOf(row), row.id]));

    let stored = await findStored();
    const missing = facts.filter((fact) => !stored.has(keyOf(fact)));
    if (missing.length > 0) {
      // Somebody else may store the same facts right now; either row will do.
      await this.db.insert(calculatedFacts).values(missing).onConflictDoNothing();
      stored = await findStored();
    }
    return facts.map((fact) => {
      const id = stored.get(keyOf(fact));
      if (id === undefined) throw new Error(`The fact ${fact.factType} was neither added nor found`);
      return id;
    });
  }
}
