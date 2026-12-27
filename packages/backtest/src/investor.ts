import type { TargetAllocation } from "@iuno/domain/allocation";
import { formatDecimal } from "@iuno/domain/decimal";
import { evaluateEligibility } from "@iuno/domain/eligibility";
import { addMonths } from "@iuno/domain/goals";
import { calculateUnitsValue, MONEY_FRACTION_DIGITS, UNIT_PRICE_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { SNAPSHOT_VERSION, toDecisionInput, type DecisionSnapshot, type SnapshotCandidate } from "@iuno/domain/recommendation";
import type { RecommendationPolicy } from "@iuno/domain/scoring";
import type { Listing, MarketView } from "./market.js";
import { momentOn } from "./days.js";

/** Somebody who adds the same amount every month and never takes anything out. The emergency fund is complete. */
export type Investor = Readonly<{
  id: string;
  name: string;
  monthlyContributionMinor: bigint;
  monthlyExpensesMinor: bigint;
  /** From 1 to 7. */
  maxInstrumentRiskLevel: number;
  knowledgeScore: number;
  /** How long the money can always stay, counted from the day of the decision. */
  horizonMonths: number;
  targetAllocation: TargetAllocation;
}>;

export type Portfolio = Readonly<{ cashMinor: bigint; /** In millionths of a unit. */ units: ReadonlyMap<string, bigint> }>;

/** Monthly expenses that the emergency fund covers. */
const EMERGENCY_FUND_MONTHS = 6n;

const money = (minor: bigint) => formatDecimal(minor, MONEY_FRACTION_DIGITS);

/** What every holding was worth, with the last price that was known. */
export function valueHoldings(view: MarketView, { units }: Portfolio): (Readonly<{ listing: Listing; valueMinor: bigint }>)[] {
  return [...units].map(([id, quantityMicros]) => {
    const price = view.latestPrice(id);
    if (price === undefined) throw new RangeError(`${id} is held but has no price on ${view.today}`);
    return { listing: view.listing(id), valueMinor: calculateUnitsValue(quantityMicros, price.unitPrice) };
  });
}

export const toCandidate = (view: MarketView, { id, assetClass, symbol, name, issuer, status, verifiedOn, facts }: Listing): Omit<SnapshotCandidate, "metrics"> => {
  const price = view.latestPrice(id);
  return {
    id, assetClass, symbol, name, issuer, currency: "IDR", status, verifiedOn, facts,
    price: price === undefined ? null : { marketSnapshotId: `${id}/${price.date}`, unitPrice: formatDecimal(price.unitPrice, UNIT_PRICE_FRACTION_DIGITS), asOf: momentOn(price.date).toISOString(), receivedAt: price.knownAt.toISOString(), source: "backtest", isFlagged: false },
  };
};

/** The snapshot that the app would have taken for this investor at that moment. */
export function takeSnapshot(view: MarketView, investor: Investor, portfolio: Portfolio, policy: RecommendationPolicy): DecisionSnapshot {
  const { today, moment } = view;
  const emergencyFund = money(investor.monthlyExpensesMinor * EMERGENCY_FUND_MONTHS);
  const maxAgeMs = (days: number) => (days + 1) * 86_400_000;
  const snapshot: DecisionSnapshot = {
    version: SNAPSHOT_VERSION,
    policyVersion: policy.version,
    evaluatedAt: moment.toISOString(),
    today,
    neededBy: addMonths(today, investor.horizonMonths),
    neededByFrom: "questionnaire",
    goal: null,
    request: { amount: money(portfolio.cashMinor), confirmedFreeCash: money(portfolio.cashMinor), committedPurchases: "0", assetClasses: null, instrumentIds: null },
    finances: { version: 1, since: today, monthlyExpenses: money(investor.monthlyExpensesMinor), emergencyFundCurrent: emergencyFund, emergencyFundTarget: emergencyFund, liquidityNeed: "0", monthlyContribution: money(investor.monthlyContributionMinor) },
    risk: { version: 1, maxInstrumentRiskLevel: investor.maxInstrumentRiskLevel, knowledgeScore: investor.knowledgeScore, largestLossPercent: null },
    limits: { settingsVersion: 0, cashBuffer: "0", ...policy.exposureLimits, excludedInstrumentIds: [], excludedIssuers: [] },
    portfolio: {
      cash: money(portfolio.cashMinor),
      isCashIncomplete: false,
      holdings: valueHoldings(view, portfolio).map(({ listing: { id, name, assetClass, issuer, facts }, valueMinor }) => {
        const pricedAt = momentOn(view.latestPrice(id)!.date);
        const maxAgeDays = assetClass === "cash" ? 0 : policy.eligibility.priceMaxAgeDays[assetClass];
        return { instrumentId: id, name, assetClass, issuer, category: facts.category, riskLevel: facts.riskLevel, value: money(valueMinor), isRepaid: false, pricedAt: pricedAt.toISOString(), isPriceCurrent: moment.getTime() - pricedAt.getTime() <= maxAgeMs(maxAgeDays) };
      }),
    },
    targetAllocation: investor.targetAllocation,
    candidates: view.listings().filter(({ assetClass }) => assetClass !== "cash").map((listing) => ({ ...toCandidate(view, listing), metrics: {} })),
  };
  // As in the app: metrics only matter for what may be bought at all.
  const { context, candidates } = toDecisionInput(snapshot);
  const eligible = new Set(evaluateEligibility(context, candidates, policy.eligibility).candidates.filter((candidate) => candidate.eligible).map(({ id }) => id));
  return { ...snapshot, candidates: snapshot.candidates.map((candidate) => eligible.has(candidate.id) ? { ...candidate, metrics: view.metrics(candidate.id) } : candidate) };
}
