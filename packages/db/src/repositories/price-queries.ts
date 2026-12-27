import { and, desc, eq, inArray, isNotNull, lte, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { IunoDatabase } from "../client.js";
import { instruments, marketSnapshots } from "../schema/core.js";
import { inUnitsOfToday } from "./corporate-action-queries.js";

/** The instrument that a price was recorded for. Join it with `isPriceOf`. */
export const pricedInstruments = alias(instruments, "priced_instruments");
export const isPriceOf = eq(pricedInstruments.id, marketSnapshots.instrumentId);
/** A price of a duplicate that was merged belongs to the instrument that remains. */
export const pricedInstrumentId = sql<string>`coalesce(${pricedInstruments.mergedIntoId}, ${pricedInstruments.id})`;

/** Invalid data never sets a value. */
export const isUsable = () => and(ne(marketSnapshots.qualityStatus, "invalid"), isNotNull(marketSnapshots.unitPrice));

/**
 * The newest usable price that was recorded for one of `pricedInstruments`. Join
 * it as a lateral: asking per instrument reads one row of the index each, while
 * looking for the newest among all prices reads years of them.
 */
function selectNewest(db: IunoDatabase, until?: Date) {
  return db
    .select({
      id: marketSnapshots.id,
      asOf: marketSnapshots.asOf,
      receivedAt: marketSnapshots.receivedAt,
      version: marketSnapshots.version,
      source: marketSnapshots.source,
      qualityStatus: marketSnapshots.qualityStatus,
      unitPrice: marketSnapshots.unitPrice,
    })
    .from(marketSnapshots)
    .where(and(isPriceOf, isUsable(), until && lte(marketSnapshots.asOf, until)))
    .orderBy(desc(marketSnapshots.asOf), desc(marketSnapshots.receivedAt), desc(marketSnapshots.version), desc(marketSnapshots.id))
    .limit(1)
    .as("newest");
}

/**
 * For a lateral join to `instruments`: the newest usable price of each, those of
 * its merged duplicates included, in the units that can be bought today.
 */
export function selectLatestPrice(db: IunoDatabase) {
  const newest = selectNewest(db);
  return db
    .select({ id: newest.id, asOf: newest.asOf, receivedAt: newest.receivedAt, source: newest.source, qualityStatus: newest.qualityStatus, unitPrice: inUnitsOfToday(newest).as("todays_unit_price") })
    .from(pricedInstruments)
    .innerJoinLateral(newest, sql`true`)
    .where(or(eq(pricedInstruments.id, instruments.id), eq(pricedInstruments.mergedIntoId, instruments.id)))
    .orderBy(desc(newest.asOf), desc(newest.receivedAt), desc(newest.version), desc(newest.id))
    .limit(1)
    .as("latest_price");
}

/** Newest usable price per instrument, optionally as far as `until`. */
export async function findLatestPrices(db: IunoDatabase, instrumentIds: string[], until?: Date) {
  if (instrumentIds.length === 0) return [];
  const newest = selectNewest(db, until);
  return db
    .selectDistinctOn([pricedInstrumentId], {
      id: newest.id,
      instrumentId: pricedInstrumentId,
      source: newest.source,
      asOf: newest.asOf,
      qualityStatus: newest.qualityStatus,
      unitPrice: sql<string>`${newest.unitPrice}`,
    })
    .from(pricedInstruments)
    .innerJoinLateral(newest, sql`true`)
    .where(inArray(pricedInstrumentId, instrumentIds))
    .orderBy(pricedInstrumentId, desc(newest.asOf), desc(newest.receivedAt), desc(newest.version), desc(newest.id));
}
