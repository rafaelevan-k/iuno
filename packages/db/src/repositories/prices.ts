import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { instruments, marketSnapshots, transactions } from "../schema/core.js";
import { withLockedUserTransaction } from "../transaction.js";
import { findActiveCorporateActions } from "./corporate-action-queries.js";
import { isPriceOf, isUsable, pricedInstrumentId, pricedInstruments } from "./price-queries.js";

export type PriceRow = {
  id: string;
  instrumentId: string;
  asOf: Date;
  unitPrice: string;
  source: string;
  qualityStatus: string;
  qualityIssues: string[];
  version: number;
  receivedAt: Date;
};

/** All that a calculation needs. */
export type UnitPriceRow = Pick<PriceRow, "id" | "instrumentId" | "asOf" | "unitPrice" | "source" | "qualityStatus">;

export type PriceRecord = {
  instrumentId: string;
  asOf: Date;
  unitPrice: string;
  source: string;
  sourceRecordId: string | null;
  qualityStatus: "valid" | "warning";
  qualityIssues: string[];
  version: number;
  receivedAt: Date;
  rawPayload: Record<string, unknown>;
  normalizedValues: Record<string, unknown>;
  normalizationVersion: string;
};

export type PricePosition = { asOf: Date; receivedAt: Date; id: string };

export type PriceHistoryOptions = {
  from?: Date | undefined;
  before?: Date | undefined;
  /** Leaves out the prices that a later one of the same moment replaced. */
  latestOnly: boolean;
  after?: PricePosition | undefined;
  limit: number;
};

/** PostgreSQL takes at most 65,535 parameters per statement, and a price has twelve. */
const INSERT_SIZE = 1_000;

const unitPriceColumns = {
  id: marketSnapshots.id,
  instrumentId: pricedInstrumentId,
  asOf: marketSnapshots.asOf,
  unitPrice: sql<string>`${marketSnapshots.unitPrice}`,
  source: marketSnapshots.source,
  qualityStatus: marketSnapshots.qualityStatus,
};
const priceColumns = {
  ...unitPriceColumns,
  qualityIssues: marketSnapshots.qualityIssues,
  version: marketSnapshots.version,
  receivedAt: marketSnapshots.receivedAt,
};

const isAbout = (instrumentIds: string[], after?: Date) => and(inArray(pricedInstrumentId, instrumentIds), isUsable(), after && gt(marketSnapshots.asOf, after));
const lastOneCounts = [asc(marketSnapshots.asOf), asc(marketSnapshots.receivedAt), asc(marketSnapshots.version), asc(marketSnapshots.id)];

/**
 * All versions of all prices of these instruments, oldest first. The last one of
 * a moment is the one that counts. Years of prices are many rows, so nothing is
 * read that a calculation does not use.
 */
export async function findUnitPrices(db: IunoDatabase, instrumentIds: string[], after?: Date): Promise<UnitPriceRow[]> {
  if (instrumentIds.length === 0) return [];
  return db.select(unitPriceColumns).from(marketSnapshots).innerJoin(pricedInstruments, isPriceOf).where(isAbout(instrumentIds, after)).orderBy(...lastOneCounts);
}

/** The same prices, with everything that is known about them. */
export async function findPrices(db: IunoDatabase, instrumentIds: string[]): Promise<PriceRow[]> {
  if (instrumentIds.length === 0) return [];
  return db.select(priceColumns).from(marketSnapshots).innerJoin(pricedInstruments, isPriceOf).where(isAbout(instrumentIds)).orderBy(...lastOneCounts);
}

export class PriceRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Holds the same lock as the catalog, so an instrument cannot be merged in between. */
  withPriceTransaction<Result>(context: { traceId: string; actorType?: "user" | "provider" }, work: (prices: PriceRepository) => Promise<Result>): Promise<Result> {
    return withLockedUserTransaction(
      this.db,
      { userId: this.ownerUserId, actorType: "user", ...context },
      "ledger",
      (transaction) => work(new PriceRepository(transaction, this.ownerUserId)),
    );
  }

  /** Every instrument that can have a price, oldest first so that names resolve the same way each time. */
  async listPricedInstruments() {
    return this.db
      .select({ id: instruments.id, name: instruments.name, symbol: instruments.symbol, assetClass: instruments.assetClass })
      .from(instruments)
      .where(isNull(instruments.mergedIntoId))
      .orderBy(asc(instruments.createdAt), asc(instruments.id));
  }

  /** The instrument that has the prices of this one, which differs after a merge. */
  async findPricedInstrument(id: string) {
    const [row] = await this.db
      .select({ id: instruments.id, name: instruments.name, symbol: instruments.symbol, assetClass: instruments.assetClass })
      .from(instruments)
      .where(sql`${instruments.id} = (select coalesce(asked.merged_into_id, asked.id) from ${instruments} as asked where asked.id = ${id})`)
      .limit(1);
    return row;
  }

  async listAll(instrumentIds: string[]): Promise<PriceRow[]> {
    return findPrices(this.db, instrumentIds);
  }

  /** See `findUnitPrices`. */
  async listUnitPrices(instrumentIds: string[], after?: Date): Promise<UnitPriceRow[]> {
    return findUnitPrices(this.db, instrumentIds, after);
  }

  /**
   * Instruments that the user probably still has. Splits are left out, which is
   * good enough to decide whose price is asked for first.
   */
  async listHeldInstrumentIds(): Promise<string[]> {
    const heldId = sql<string>`coalesce(${instruments.mergedIntoId}, ${instruments.id})`;
    const rows = await this.db
      .select({ id: heldId })
      .from(transactions)
      .innerJoin(instruments, eq(instruments.id, transactions.instrumentId))
      .where(and(eq(transactions.userId, this.ownerUserId), isNull(transactions.voidedAt)))
      .groupBy(heldId)
      .having(sql`sum(case when ${transactions.type} in ('buy', 'subscription') then ${transactions.quantity} when ${transactions.type} in ('sell', 'redemption') then -${transactions.quantity} else 0 end) <> 0`);
    return rows.map(({ id }) => id);
  }

  /** The newest price that the user paid or got, per instrument. */
  async listLastTraded(instrumentIds: string[]): Promise<{ instrumentId: string; occurredAt: Date; unitPrice: string }[]> {
    if (instrumentIds.length === 0) return [];
    return this.db
      .selectDistinctOn([transactions.instrumentId], {
        instrumentId: sql<string>`${transactions.instrumentId}`,
        occurredAt: transactions.occurredAt,
        unitPrice: sql<string>`${transactions.unitPrice}`,
      })
      .from(transactions)
      .where(and(
        eq(transactions.userId, this.ownerUserId),
        inArray(transactions.instrumentId, instrumentIds),
        isNull(transactions.voidedAt),
        sql`${transactions.unitPrice} > 0`,
      ))
      .orderBy(transactions.instrumentId, desc(transactions.occurredAt), desc(transactions.id));
  }

  /** Splits and the like of these instruments, or of every one. */
  listCorporateActions(instrumentIds?: string[]) {
    return findActiveCorporateActions(this.db, instrumentIds);
  }

  async add(records: PriceRecord[]): Promise<PriceRow[]> {
    const added: PriceRow[] = [];
    for (let start = 0; start < records.length; start += INSERT_SIZE) {
      const rows = await this.db.insert(marketSnapshots).values(records.slice(start, start + INSERT_SIZE)).returning();
      added.push(...rows.map((row) => ({ ...row, unitPrice: row.unitPrice ?? "" })));
    }
    return added;
  }

  async listHistory(instrumentId: string, { from, before, latestOnly, after, limit }: PriceHistoryOptions): Promise<PriceRow[]> {
    const newer = sql`(newer.received_at, newer.version, newer.id) > (${marketSnapshots.receivedAt}, ${marketSnapshots.version}, ${marketSnapshots.id})`;
    return this.db
      .select(priceColumns)
      .from(marketSnapshots)
      .innerJoin(pricedInstruments, isPriceOf)
      .where(and(
        eq(pricedInstrumentId, instrumentId),
        isUsable(),
        from && gte(marketSnapshots.asOf, from),
        before && lt(marketSnapshots.asOf, before),
        latestOnly ? sql`not exists (
          select 1 from ${marketSnapshots} as newer
          join ${instruments} as priced_as on priced_as.id = newer.instrument_id
          where coalesce(priced_as.merged_into_id, priced_as.id) = ${instrumentId}
            and newer.as_of = ${marketSnapshots.asOf} and newer.quality_status <> 'invalid' and newer.unit_price is not null and ${newer}
        )` : undefined,
        after && sql`(${marketSnapshots.asOf}, ${marketSnapshots.receivedAt}, ${marketSnapshots.id}) < (${after.asOf.toISOString()}::timestamptz, ${after.receivedAt.toISOString()}::timestamptz, ${after.id}::uuid)`,
      ))
      .orderBy(desc(marketSnapshots.asOf), desc(marketSnapshots.receivedAt), desc(marketSnapshots.id))
      .limit(limit);
  }
}
