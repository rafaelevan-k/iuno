import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull, lte, ne, or, sql, type SQL } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { instruments, journalEntries, marketSnapshots, transactions, userSettings, watchlistItems } from "../schema/core.js";
import { withLockedUserTransaction } from "../transaction.js";
import { findActiveCorporateActions, todaysUnitPrice } from "./corporate-action-queries.js";

type InstrumentRow = typeof instruments.$inferSelect;

export type InstrumentFactsRecord = Pick<
  InstrumentRow,
  | "minimumOrder"
  | "lotSize"
  | "feeSchedule"
  | "riskLevel"
  | "horizonMonthsMinimum"
  | "liquidityTerms"
  | "category"
  | "benchmark"
  | "couponRate"
  | "couponsPerYear"
  | "faceValue"
  | "maturityDate"
  | "rating"
  | "metadataStatus"
  | "metadataSource"
  | "metadataVerifiedOn"
>;

export type InstrumentIdentityRecord = Pick<InstrumentRow, "assetClass" | "symbol" | "name" | "issuerOrManager" | "status">;

export type CatalogInstrumentRow = InstrumentRow & {
  minimumPurchase: string | null;
  price: { marketSnapshotId: string; unitPrice: string; asOf: Date; receivedAt: Date; source: string; qualityStatus: string } | null;
};

export type InstrumentSort = "name" | "minimumPurchase" | "riskLevel";
/** Place of an instrument in a list with that sort. */
export type InstrumentPosition = { key: string; name: string; id: string };

export type InstrumentListOptions = {
  search?: string | undefined;
  assetClass?: string | undefined;
  maxMinimumPurchase?: string | undefined;
  maxRiskLevel?: number | undefined;
  horizonMonths?: number | undefined;
  issuer?: string | undefined;
  /** Every status when it is left out. */
  status?: string | undefined;
  metadataStatus?: string | undefined;
  priceQuality?: string | undefined;
  /** Per asset class the moment before which a price is stale. */
  staleBefore: Readonly<Record<string, Date>>;
  sort: InstrumentSort;
  after?: InstrumentPosition | undefined;
  limit: number;
};

/** A price of a duplicate that was merged belongs to the instrument that remains. */
export const pricedInstrumentId = sql<string>`(select coalesce(priced.merged_into_id, priced.id) from ${instruments} as priced where priced.id = ${marketSnapshots.instrumentId})`;

/** Matches the text itself, also when it has a wildcard in it. */
const contains = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

export class InstrumentRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Holds the lock of the ledger, because a merge moves its transactions. */
  withCatalogTransaction<Result>(
    context: { traceId: string },
    work: (catalog: InstrumentRepository) => Promise<Result>,
  ): Promise<Result> {
    return withLockedUserTransaction(
      this.db,
      { userId: this.ownerUserId, actorType: "user", traceId: context.traceId },
      "ledger",
      (transaction) => work(new InstrumentRepository(transaction, this.ownerUserId)),
    );
  }

  async list(options: InstrumentListOptions): Promise<(CatalogInstrumentRow & { position: InstrumentPosition })[]> {
    const { search, issuer, after } = options;
    const { price, minimumPurchase, select } = this.catalog();
    const limits = Object.entries(options.staleBefore).map(([assetClass, moment]) => sql`when ${assetClass} then ${moment.toISOString()}::timestamptz`);
    const priceQuality = sql`case
      when ${price.asOf} is null then 'unavailable'
      when ${price.qualityStatus} = 'stale' or ${price.asOf} < (case ${instruments.assetClass} ${sql.join(limits, sql` `)} end) then 'stale'
      else ${price.qualityStatus}
    end`;
    // Unknown values sort behind every known one.
    const key = {
      name: sql<string>`0::numeric`,
      minimumPurchase: sql<string>`coalesce(${minimumPurchase}, 1e20)`,
      riskLevel: sql<string>`coalesce(${this.verified(instruments.riskLevel)}, 100)`,
    }[options.sort];
    const name = sql<string>`lower(${instruments.name})`;
    const rows = await select({ key: sql<string>`(${key})::text`, sortName: name })
      .where(and(
        isNull(instruments.mergedIntoId),
        options.status === undefined ? undefined : eq(instruments.status, options.status),
        options.assetClass === undefined ? undefined : eq(instruments.assetClass, options.assetClass),
        search === undefined ? undefined : or(
          ilike(instruments.name, contains(search)),
          ilike(instruments.symbol, contains(search)),
          ilike(instruments.issuerOrManager, contains(search)),
        ),
        issuer === undefined ? undefined : ilike(instruments.issuerOrManager, contains(issuer)),
        options.maxMinimumPurchase === undefined ? undefined : sql`${minimumPurchase} <= ${options.maxMinimumPurchase}::numeric`,
        options.maxRiskLevel === undefined ? undefined : sql`${this.verified(instruments.riskLevel)} <= ${options.maxRiskLevel}`,
        options.horizonMonths === undefined ? undefined : sql`${this.verified(instruments.horizonMonthsMinimum)} <= ${options.horizonMonths}`,
        options.metadataStatus === undefined ? undefined : eq(instruments.metadataStatus, options.metadataStatus),
        options.priceQuality === undefined ? undefined : sql`${priceQuality} = ${options.priceQuality}`,
        after === undefined ? undefined : sql`(${key}, ${name}, ${instruments.id}) > (${after.key}::numeric, ${after.name}, ${after.id}::uuid)`,
      ))
      .orderBy(asc(key), asc(name), asc(instruments.id))
      .limit(options.limit);
    return rows.map(({ key: position, sortName, ...row }) => ({
      ...toCatalogRow(row),
      position: { key: position, name: sortName, id: row.instrument.id },
    }));
  }

  /** An instrument that was merged answers as the one that replaced it. */
  async get(id: string): Promise<CatalogInstrumentRow | undefined> {
    const { select } = this.catalog();
    const [row] = await select({})
      .where(sql`${instruments.id} = (select coalesce(asked.merged_into_id, asked.id) from ${instruments} as asked where asked.id = ${id})`)
      .limit(1);
    return row && toCatalogRow(row);
  }

  /** In no particular order; an unknown ID is left out. */
  async getMany(ids: string[]): Promise<CatalogInstrumentRow[]> {
    if (ids.length === 0) return [];
    return (await this.catalog().select({}).where(inArray(instruments.id, ids))).map(toCatalogRow);
  }

  /** Everything that could be bought, whether or not it is any good, with its latest usable price. */
  async listCandidates({ assetClasses, ids }: { assetClasses?: readonly string[] | undefined; ids?: readonly string[] | undefined }): Promise<CatalogInstrumentRow[]> {
    if (assetClasses?.length === 0 || ids?.length === 0) return [];
    const rows = await this.catalog().select({})
      .where(and(
        isNull(instruments.mergedIntoId),
        ne(instruments.assetClass, "cash"),
        assetClasses && inArray(instruments.assetClass, [...assetClasses]),
        ids && inArray(instruments.id, [...ids]),
      ))
      .orderBy(asc(instruments.id));
    return rows.map(toCatalogRow);
  }

  async create(record: InstrumentIdentityRecord & InstrumentFactsRecord & { externalId: string }): Promise<string> {
    const [created] = await this.db.insert(instruments).values(record).returning({ id: instruments.id });
    if (created === undefined) throw new Error("The instrument was not returned");
    return created.id;
  }

  async update(id: string, record: InstrumentIdentityRecord & InstrumentFactsRecord): Promise<void> {
    await this.db.update(instruments)
      .set({ ...record, version: sql`${instruments.version} + 1` })
      .where(and(eq(instruments.id, id), isNull(instruments.mergedIntoId)));
  }

  /** Whether somebody else has it in their ledger, watches it, or wrote about it. */
  async isUsedByOthers(id: string): Promise<boolean> {
    // Only the database knows about the other users.
    const [answer] = await this.db.select({ isUsed: sql<boolean>`public.iuno_is_instrument_used_by_others(${id}, ${this.ownerUserId})` }).from(sql`(select 1) as one`);
    return answer?.isUsed ?? true;
  }

  /** Splits and the like of these instruments, or of every one. */
  listCorporateActions(instrumentIds?: string[]) {
    return findActiveCorporateActions(this.db, instrumentIds);
  }

  /** Call inside `withCatalogTransaction`. Returns how many transactions moved. */
  async merge(sourceId: string, targetId: string): Promise<number> {
    const moved = await this.db.update(transactions)
      .set({ instrumentId: targetId, version: sql`${transactions.version} + 1` })
      .where(and(eq(transactions.userId, this.ownerUserId), eq(transactions.instrumentId, sourceId)))
      .returning({ id: transactions.id });
    await this.db.update(userSettings)
      .set({
        excludedInstrumentIds: sql`(select jsonb_agg(distinct case when excluded_id = ${sourceId}::text then ${targetId}::text else excluded_id end) from jsonb_array_elements_text(${userSettings.excludedInstrumentIds}) as excluded_id)`,
        version: sql`${userSettings.version} + 1`,
      })
      .where(and(eq(userSettings.userId, this.ownerUserId), sql`${userSettings.excludedInstrumentIds} @> to_jsonb(${sourceId}::text)`));
    // Whoever watches both keeps the entry of the instrument that remains. Nobody else has the source.
    const watched = sql`exists (select 1 from ${watchlistItems} as kept where kept.user_id = ${watchlistItems.userId} and kept.instrument_id = ${targetId})`;
    await this.db.delete(watchlistItems).where(and(eq(watchlistItems.userId, this.ownerUserId), eq(watchlistItems.instrumentId, sourceId), watched));
    await this.db.update(watchlistItems)
      .set({ instrumentId: targetId, version: sql`${watchlistItems.version} + 1` })
      .where(and(eq(watchlistItems.userId, this.ownerUserId), eq(watchlistItems.instrumentId, sourceId)));
    await this.db.update(journalEntries)
      .set({ instrumentId: targetId, version: sql`${journalEntries.version} + 1` })
      .where(and(eq(journalEntries.userId, this.ownerUserId), eq(journalEntries.instrumentId, sourceId)));
    // Earlier duplicates of the source follow it, so one step always finds the instrument that remains.
    await this.db.update(instruments)
      .set({ mergedIntoId: targetId, version: sql`${instruments.version} + 1` })
      .where(or(eq(instruments.id, sourceId), eq(instruments.mergedIntoId, sourceId)));
    return moved.length;
  }

  /** A fact that nobody verified is unknown, whatever its column holds. */
  private verified(column: typeof instruments.riskLevel | typeof instruments.horizonMonthsMinimum | typeof instruments.minimumOrder | typeof instruments.lotSize) {
    return sql`case when ${instruments.metadataVerifiedOn} is not null then ${column} end`;
  }

  private catalog() {
    const price = this.db
      .select({
        marketSnapshotId: marketSnapshots.id,
        // The minimum for a lot has to be in the units that can be bought today.
        unitPrice: todaysUnitPrice.as("todays_unit_price"),
        asOf: marketSnapshots.asOf,
        receivedAt: marketSnapshots.receivedAt,
        source: marketSnapshots.source,
        qualityStatus: marketSnapshots.qualityStatus,
      })
      .from(marketSnapshots)
      .where(and(sql`${pricedInstrumentId} = ${instruments.id}`, ne(marketSnapshots.qualityStatus, "invalid"), isNotNull(marketSnapshots.unitPrice)))
      .orderBy(desc(marketSnapshots.asOf), desc(marketSnapshots.receivedAt), desc(marketSnapshots.version), desc(marketSnapshots.id))
      .limit(1)
      .as("latest_price");
    const minimumOrder = this.verified(instruments.minimumOrder);
    const lotValue = sql`${this.verified(instruments.lotSize)} * ${price.unitPrice}`;
    // Shares are bought by the lot, so without a price their minimum is unknown.
    const minimumPurchase = sql<string | null>`case
      when ${minimumOrder} is null then null
      when ${instruments.assetClass} = 'equity' and ${lotValue} is null then null
      else ceil(greatest(${minimumOrder}, coalesce(${lotValue}, 0)) * 100) / 100
    end`;
    const select = <Extra extends Record<string, SQL>>(extra: Extra) => this.db
      .select({ instrument: instruments, price: { marketSnapshotId: price.marketSnapshotId, unitPrice: price.unitPrice, asOf: price.asOf, receivedAt: price.receivedAt, source: price.source, qualityStatus: price.qualityStatus }, minimumPurchase, ...extra })
      .from(instruments)
      .leftJoinLateral(price, sql`true`);
    return { price, minimumPurchase, select };
  }
}

type SelectedRow = {
  instrument: InstrumentRow;
  minimumPurchase: string | null;
  price: { marketSnapshotId: string | null; unitPrice: string | null; asOf: Date | null; receivedAt: Date | null; source: string | null; qualityStatus: string | null } | null;
};

function toCatalogRow({ instrument, minimumPurchase, price }: SelectedRow): CatalogInstrumentRow {
  const { marketSnapshotId = null, unitPrice = null, asOf = null, receivedAt = null, source = null, qualityStatus = null } = price ?? {};
  return {
    ...instrument,
    minimumPurchase,
    price: marketSnapshotId === null || unitPrice === null || asOf === null || receivedAt === null || source === null || qualityStatus === null ? null : { marketSnapshotId, unitPrice, asOf, receivedAt, source, qualityStatus },
  };
}

/** Newest usable price per instrument, optionally as far as `until`; invalid data never sets a value. */
export async function findLatestPrices(db: IunoDatabase, instrumentIds: string[], until?: Date) {
  if (instrumentIds.length === 0) return [];
  const ids = sql.join(instrumentIds.map((id) => sql`${id}::uuid`), sql`, `);
  return db
    .selectDistinctOn([pricedInstrumentId], {
      id: marketSnapshots.id,
      instrumentId: pricedInstrumentId,
      source: marketSnapshots.source,
      asOf: marketSnapshots.asOf,
      qualityStatus: marketSnapshots.qualityStatus,
      unitPrice: sql<string>`${marketSnapshots.unitPrice}`,
    })
    .from(marketSnapshots)
    .where(and(
      sql`${pricedInstrumentId} in (${ids})`,
      ne(marketSnapshots.qualityStatus, "invalid"),
      isNotNull(marketSnapshots.unitPrice),
      until && lte(marketSnapshots.asOf, until),
    ))
    .orderBy(pricedInstrumentId, desc(marketSnapshots.asOf), desc(marketSnapshots.receivedAt), desc(marketSnapshots.version), desc(marketSnapshots.id));
}
