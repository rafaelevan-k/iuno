import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";

import type { PricedModel } from "./models.js";
import type { AiUsage } from "./provider.js";

/** Prices are per million tokens, so a price in millionths of a dollar times tokens is in this many digits of a dollar. */
const PRICE_FRACTION_DIGITS = 6;
export const USD_FRACTION_DIGITS = 12;
const RUPIAH_FRACTION_DIGITS = 2;

export type AiCost = Readonly<{
  /** Exactly what the price list says. */
  usd: string;
  /** Rounded up to a whole sen, so that a budget never gets more than it holds. */
  idr: string;
}>;

const priceOf = (price: string) => parseDecimal(price, PRICE_FRACTION_DIGITS);

function toCost(usd: bigint, idrPerUsd: string): AiCost {
  const scale = 10n ** BigInt(USD_FRACTION_DIGITS);
  const sen = usd * parseDecimal(idrPerUsd, RUPIAH_FRACTION_DIGITS);
  return { usd: formatDecimal(usd, USD_FRACTION_DIGITS), idr: formatDecimal((sen + scale - 1n) / scale, RUPIAH_FRACTION_DIGITS) };
}

/** What a request cost. `idrPerUsd` is what a dollar costs the user, tax included. */
export function costOf({ prices }: PricedModel, { inputTokens, cachedInputTokens, cacheWriteTokens, outputTokens }: AiUsage, idrPerUsd: string): AiCost {
  const plainTokens = Math.max(0, inputTokens - cachedInputTokens - cacheWriteTokens);
  const usd = [[plainTokens, prices.input], [cachedInputTokens, prices.cachedInput], [cacheWriteTokens, prices.cacheWrite], [outputTokens, prices.output]] as const;
  return toCost(usd.reduce((sum, [tokens, price]) => sum + BigInt(tokens) * priceOf(price), 0n), idrPerUsd);
}

/** The most that a request with this much input can cost: all of it new, and an answer as long as it may be. */
export function largestCostOf({ prices, limits }: PricedModel, inputTokens: number, idrPerUsd: string): AiCost {
  const [input, cacheWrite] = [priceOf(prices.input), priceOf(prices.cacheWrite)];
  return toCost(BigInt(inputTokens) * (cacheWrite > input ? cacheWrite : input) + BigInt(limits.outputTokens) * priceOf(prices.output), idrPerUsd);
}
