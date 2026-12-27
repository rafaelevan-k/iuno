import { and, asc, eq, inArray, isNull, sql, type AnyColumn } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { IunoDatabase } from "../client.js";
import { corporateActions, instruments } from "../schema/core.js";

type ActionRow = typeof corporateActions.$inferSelect;

export type CorporateActionRow = Omit<ActionRow, "cancelsId"> & { cancelledAt: Date | null };
export const cancellation = alias(corporateActions, "cancellation");

export function selectActions(db: IunoDatabase) {
  return db
    .select({
      id: corporateActions.id,
      instrumentId: corporateActions.instrumentId,
      type: corporateActions.type,
      effectiveDate: corporateActions.effectiveDate,
      unitsBefore: corporateActions.unitsBefore,
      unitsAfter: corporateActions.unitsAfter,
      fractionRule: corporateActions.fractionRule,
      principalPerUnit: corporateActions.principalPerUnit,
      source: corporateActions.source,
      createdAt: corporateActions.createdAt,
      cancelledAt: cancellation.createdAt,
    })
    .from(corporateActions)
    .leftJoin(cancellation, eq(cancellation.cancelsId, corporateActions.id));
}

/**
 * Every action that counts, in the order in which they take effect. Without
 * IDs it gives those of the whole catalog, which are few.
 */
export async function findActiveCorporateActions(db: IunoDatabase, instrumentIds?: string[]): Promise<CorporateActionRow[]> {
  if (instrumentIds?.length === 0) return [];
  return selectActions(db)
    .where(and(
      isNull(corporateActions.cancelsId),
      isNull(cancellation.id),
      instrumentIds && inArray(corporateActions.instrumentId, instrumentIds),
    ))
    .orderBy(asc(corporateActions.effectiveDate), asc(corporateActions.createdAt), asc(corporateActions.id));
}

/** That price of a moment in the units of today. For a query over `instruments`. */
export const inUnitsOfToday = (price: { unitPrice: AnyColumn; asOf: AnyColumn }) => sql<string>`(
  select round(${price.unitPrice} * public.iuno_product(split.units_before) / public.iuno_product(split.units_after), 8)
  from ${corporateActions} as split
  where split.instrument_id = ${instruments.id}
    and split.units_before is not null
    and split.cancels_id is null
    and not exists (select 1 from ${corporateActions} as cancelled where cancelled.cancels_id = split.id)
    and split.effective_date > (${price.asOf} at time zone 'Asia/Jakarta')::date
    and split.effective_date <= (now() at time zone 'Asia/Jakarta')::date
)`;
