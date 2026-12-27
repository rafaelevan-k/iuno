import { and, asc, eq, isNull, ne } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { instruments } from "../schema/core.js";
import { readAtOneMoment } from "../transaction.js";
import { findActiveCorporateActions, type CorporateActionRow } from "./corporate-action-queries.js";
import { findPrices, type PriceRow } from "./prices.js";

export type MarketHistory = { instruments: (typeof instruments.$inferSelect)[]; prices: PriceRow[]; actions: CorporateActionRow[] };

/**
 * The whole catalog with everything that was ever recorded about its prices, for
 * a backtest. What is not for sale anymore is in there too, because leaving out
 * what failed makes the past look better than it was.
 */
export async function readMarketHistory(db: IunoDatabase): Promise<MarketHistory> {
  return readAtOneMoment(db, async (moment) => {
    const catalog = await moment.select().from(instruments).where(and(isNull(instruments.mergedIntoId), ne(instruments.assetClass, "cash"), eq(instruments.currency, "IDR"))).orderBy(asc(instruments.id));
    const ids = catalog.map(({ id }) => id);
    return { instruments: catalog, prices: await findPrices(moment, ids), actions: await findActiveCorporateActions(moment, ids) };
  });
}
