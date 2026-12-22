import { parseDecimal } from "../decimal/index.js";
import { UNIT_PRICE_FRACTION_DIGITS } from "../portfolio/unit-price.js";
import type { PricedAssetClass } from "./freshness.js";

/** Why somebody has to look at a price before it is used. */
export type PriceWarning = "unusual_change" | "weekend";

/** One price for a day in Jakarta. */
export type DatedPrice = Readonly<{ date: string; unitPrice: string }>;
export type PriceCandidate = DatedPrice & Readonly<{ key: number }>;

export type PriceAssessment = Readonly<{
  warnings: readonly PriceWarning[];
  /** The price that it was compared with; null when there is none yet. */
  comparedWith: DatedPrice | null;
  /** Change from that price in hundredths of a percent. */
  changeBps: number | null;
}>;

/**
 * Largest change within a month that still looks normal, in hundredths of a
 * percent. Shares may move 35% in one day on the Indonesian exchange; a money
 * market fund barely moves at all.
 */
const NORMAL_CHANGE_BPS: Readonly<Record<PricedAssetClass, number>> = {
  money_market_fund: 200,
  bond_fund: 500,
  equity_fund: 1_500,
  government_bond: 1_000,
  corporate_bond: 1_000,
  equity: 3_500,
};
const FALLBACK_CHANGE_BPS = 1_500;
const DAY_MS = 24 * 60 * 60 * 1_000;

const isWeekend = (date: string) => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());
const daysBetween = (left: string, right: string) => Math.abs(Date.parse(left) - Date.parse(right)) / DAY_MS;

function changeOf(price: DatedPrice, reference: DatedPrice): number {
  const [now, then] = [price, reference].map(({ unitPrice }) => parseDecimal(unitPrice, UNIT_PRICE_FRACTION_DIGITS)) as [bigint, bigint];
  return Number(((now - then) * 10_000n) / then);
}

/**
 * Compares new prices of one instrument with its history and with each other.
 * A price that looks wrong is never used to judge the ones after it, so a
 * single typing error does not make the next correct price look wrong too.
 */
export function assessPrices(
  assetClass: string,
  known: readonly DatedPrice[],
  candidates: readonly PriceCandidate[],
): Map<number, PriceAssessment> {
  const limit = NORMAL_CHANGE_BPS[assetClass as PricedAssetClass] ?? FALLBACK_CHANGE_BPS;
  const trusted = [...known].sort((left, right) => left.date.localeCompare(right.date));
  const result = new Map<number, PriceAssessment>();
  for (const candidate of [...candidates].sort((left, right) => left.date.localeCompare(right.date))) {
    // The price of the same day is what this one corrects, so it proves nothing.
    const later = trusted.findIndex(({ date }) => date > candidate.date);
    const earlier = trusted.findLast(({ date }) => date < candidate.date);
    const comparedWith = earlier ?? (later === -1 ? undefined : trusted[later]) ?? null;
    const changeBps = comparedWith === null ? null : changeOf(candidate, comparedWith);
    const months = comparedWith === null ? 0 : Math.floor(daysBetween(candidate.date, comparedWith.date) / 30);
    const warnings: PriceWarning[] = [];
    if (changeBps !== null && Math.abs(changeBps) > limit * (months + 1)) warnings.push("unusual_change");
    if (assetClass === "equity" && isWeekend(candidate.date)) warnings.push("weekend");
    if (!warnings.includes("unusual_change")) trusted.splice(later === -1 ? trusted.length : later, 0, candidate);
    result.set(candidate.key, { warnings, comparedWith: comparedWith && { date: comparedWith.date, unitPrice: comparedWith.unitPrice }, changeBps });
  }
  return result;
}
