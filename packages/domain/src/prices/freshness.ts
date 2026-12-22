export type PricedAssetClass = "money_market_fund" | "bond_fund" | "equity_fund" | "government_bond" | "corporate_bond" | "equity";
export type PriceMaxAge = Readonly<Record<PricedAssetClass, number>>;

/**
 * Days after which a price no longer says what something is worth. Funds and
 * shares get a new one every trading day, so five days cover a long weekend;
 * bonds trade less often.
 */
export const DEFAULT_PRICE_MAX_AGE_DAYS: PriceMaxAge = {
  money_market_fund: 5,
  bond_fund: 5,
  equity_fund: 5,
  equity: 5,
  government_bond: 14,
  corporate_bond: 30,
};

const DAY_MS = 24 * 60 * 60 * 1_000;

/** A price from before this moment is stale. */
export function staleBefore(assetClass: string, now: Date, maxAge: PriceMaxAge = DEFAULT_PRICE_MAX_AGE_DAYS): Date {
  // Cash has no price; it can only turn up here through old data.
  const days = maxAge[assetClass as PricedAssetClass] ?? 0;
  // One more day, because a price counts from the start of the day it is for.
  return new Date(now.getTime() - (days + 1) * DAY_MS);
}

/** What is wrong with a stored price at this moment. Age counts for more than an unusual value. */
export function describePriceQuality(
  price: Readonly<{ assetClass: string; asOf: Date; qualityStatus: string }>,
  now: Date,
  maxAge?: PriceMaxAge,
): "valid" | "warning" | "stale" {
  if (price.qualityStatus === "stale" || price.asOf < staleBefore(price.assetClass, now, maxAge)) return "stale";
  return price.qualityStatus === "warning" ? "warning" : "valid";
}
