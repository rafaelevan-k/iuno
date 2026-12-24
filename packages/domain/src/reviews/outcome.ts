import { addMonths } from "../internal/calendar.js";
import { changeBetween, priceOn, type PricePoint } from "../metrics/index.js";
import { REVIEW_RULES } from "./rules.js";

/** What became of one trade. It says nothing about whether the decision was a good one. */
export type TradeOutcome = Readonly<{
  from: string;
  /** The day of the last price, or of the sale. */
  to: string;
  returnPercent: number;
  /** What the benchmark did in the same time; null when that is not known. */
  benchmarkPercent: number | null;
  /** Too short for this instrument to tell more than how much its price moves. */
  isShortPeriod: boolean;
}>;

type Context = Readonly<{
  /** Oldest first, in the units of today. */
  benchmark: readonly PricePoint[];
  /** How long the instrument is meant to be held; null when that is not known. */
  horizonMonths: number | null;
}>;

const describe = (from: string, to: string, returnPercent: number, { benchmark, horizonMonths }: Context): TradeOutcome => ({
  from,
  to,
  returnPercent,
  benchmarkPercent: changeBetween(benchmark, from, to),
  isShortPeriod: to < addMonths(from, Math.max(REVIEW_RULES.minimumMonths, horizonMonths ?? 0)),
});

/**
 * How the price moved since a purchase, without income, fees and tax. `bought`
 * is what was paid, in the units of today. Null as long as there is no later price.
 */
export function measurePurchase({ bought, prices, through, ...context }: Context & Readonly<{ bought: PricePoint; prices: readonly PricePoint[]; through: string }>): TradeOutcome | null {
  const last = priceOn(prices, through);
  if (last === undefined || last.date <= bought.date || bought.unitPrice === 0n) return null;
  return describe(bought.date, last.date, (Number(last.unitPrice) / Number(bought.unitPrice) - 1) * 100, context);
}

/** What a sale brought in after fees and tax, compared with what the units had cost. */
export function measureSale({ heldSince, soldOn, costMinor, netProceedsMinor, ...context }: Context & Readonly<{ heldSince: string; soldOn: string; costMinor: bigint; netProceedsMinor: bigint }>): TradeOutcome | null {
  return costMinor === 0n ? null : describe(heldSince, soldOn, (Number(netProceedsMinor) / Number(costMinor) - 1) * 100, context);
}
