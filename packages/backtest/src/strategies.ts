import { createOrderSizes } from "@iuno/domain/allocation";
import { parseDecimal } from "@iuno/domain/decimal";
import { DEFAULT_PRICE_MAX_AGE_DAYS } from "@iuno/domain/prices";
import { QUANTITY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { decide, toDecisionInput } from "@iuno/domain/recommendation";
import type { InstrumentClass } from "@iuno/domain/instruments";
import type { RecommendationPolicy } from "@iuno/domain/scoring";
import { addDays } from "./days.js";
import { takeSnapshot, toCandidate, valueHoldings, type Investor, type Portfolio } from "./investor.js";
import type { MarketView } from "./market.js";

/** A fund is bought for the amount, anything else by the number of units. */
export type PlacedOrder = Readonly<{ instrumentId: string; grossMinor: bigint; quantityMicros: bigint }>;
export type Situation = Readonly<{ view: MarketView; investor: Investor; portfolio: Portfolio }>;
export type Advice = Readonly<{
  action: string;
  orders: readonly PlacedOrder[];
  /** IDs from the best to the worst, of every kind that was ranked. */
  rankings: Readonly<Record<string, readonly string[]>>;
}>;

export type Strategy = Readonly<{ id: string; name: string; advise: (situation: Situation) => Advice }>;

/** What Iuno would have recommended with this policy, and doing exactly that. */
export function followPolicy(policy: RecommendationPolicy, name = `Kebijakan ${policy.version}`): Strategy {
  return {
    id: policy.version,
    name,
    advise({ view, investor, portfolio }) {
      const { action, plan, scores } = decide(toDecisionInput(takeSnapshot(view, investor, portfolio, policy)), policy);
      const rankings: Record<string, string[]> = {};
      for (const { id, kind } of scores) (rankings[kind] ??= []).push(id);
      return { action, rankings, orders: plan.purchases.map(({ candidateId, grossMinor, quantity }) => ({ instrumentId: candidateId, grossMinor, quantityMicros: parseDecimal(quantity, QUANTITY_FRACTION_DIGITS) })) };
    },
  };
}

const TARGET_FRACTION_DIGITS = 4;
const WHOLE_TARGET = 100n * 10n ** BigInt(TARGET_FRACTION_DIGITS);

/**
 * Picks without judging: what costs the least a year of what is for sale in the class, then the lowest ID. What was
 * picked once stays the choice for as long as it is for sale.
 */
function pickOne(view: MarketView, assetClass: InstrumentClass, held: Portfolio["units"]) {
  if (assetClass === "cash") return undefined;
  const oldest = addDays(view.today, -DEFAULT_PRICE_MAX_AGE_DAYS[assetClass]);
  const cost = (annualPercent: string | null | undefined) => Number(annualPercent ?? 0);
  return view.listings()
    .filter((listing) => listing.assetClass === assetClass && listing.status === "active" && listing.verifiedOn !== null && (view.latestPrice(listing.id)?.date ?? "") >= oldest)
    .sort((left, right) => Number(held.has(right.id)) - Number(held.has(left.id)) || cost(left.facts.fees?.annualPercent) - cost(right.facts.fees?.annualPercent) || (left.id < right.id ? -1 : 1))[0];
}

/** Spends every contribution on whatever is furthest behind a fixed mix, one product per class. No score, no limits, no profile. */
function buyMix(id: string, name: string, mixOf: (investor: Investor) => Investor["targetAllocation"]): Strategy {
  return {
    id,
    name,
    advise({ view, investor, portfolio }) {
      const holdings = valueHoldings(view, portfolio);
      const totalMinor = holdings.reduce((sum, { valueMinor }) => sum + valueMinor, portfolio.cashMinor);
      const orders: PlacedOrder[] = [];
      let cashMinor = portfolio.cashMinor;
      const behind = (Object.entries(mixOf(investor)) as [InstrumentClass, string][]).map(([assetClass, share]) => {
        const heldMinor = holdings.reduce((sum, { listing, valueMinor }) => listing.assetClass === assetClass ? sum + valueMinor : sum, 0n);
        return { assetClass, shortMinor: (totalMinor * parseDecimal(share, TARGET_FRACTION_DIGITS)) / WHOLE_TARGET - heldMinor };
      }).filter(({ shortMinor }) => shortMinor > 0n).sort((left, right) => left.shortMinor > right.shortMinor ? -1 : 1);
      for (const { assetClass, shortMinor } of behind) {
        const listing = pickOne(view, assetClass, portfolio.units);
        const sizes = listing && createOrderSizes(toDecisionCandidate(view, listing));
        if (listing === undefined || !sizes) continue;
        const wanted = (shortMinor < cashMinor ? shortMinor : cashMinor) / sizes.unitMinor;
        let units = wanted > sizes.smallest ? wanted : sizes.smallest;
        while (units >= sizes.smallest && sizes.size(units).totalMinor > cashMinor) units -= 1n;
        if (units < sizes.smallest) continue;
        const { grossMinor, quantityMicros, totalMinor: spentMinor } = sizes.size(units);
        orders.push({ instrumentId: listing.id, grossMinor, quantityMicros });
        cashMinor -= spentMinor;
      }
      return { action: orders.length > 0 ? "CONSIDER_BUY" : "ACCUMULATE_CASH", orders, rankings: {} };
    },
  };
}

const toDecisionCandidate = (view: MarketView, listing: Parameters<typeof toCandidate>[1]) => {
  const { price, ...candidate } = toCandidate(view, listing);
  return { ...candidate, price: price && { unitPrice: price.unitPrice, asOf: new Date(price.asOf) } };
};

/** What the policy has to be worth its trouble against. */
export const SAVE_IN_MONEY_MARKET = buyMix("money-market", "Menabung di pasar uang", () => ({ money_market_fund: "100" }));
export const FIXED_MIX = buyMix("fixed-mix", "Alokasi tetap", ({ targetAllocation }) => targetAllocation);
export const BASELINES: readonly Strategy[] = [SAVE_IN_MONEY_MARKET, FIXED_MIX];
