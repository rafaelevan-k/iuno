import { AGGRESSIVE_RISK_LEVEL, type BehaviorSignalType } from "../behavior/index.js";
import { formatDecimal } from "../decimal/index.js";
import { evaluateCashBufferGate, evaluateFreshnessGate, type CashGateInput, type CashGateResult } from "../gates/index.js";
import { calculateSmallestPurchase, findMissingFacts, type InstrumentClass, type InstrumentFacts, type OrderFee, type SmallestPurchase } from "../instruments/index.js";
import { addDays, addMonths, wholeMonthsUntil } from "../internal/calendar.js";
import { shareAboveLimit } from "../internal/shares.js";
import { normalizeWords } from "../internal/words.js";
import { MONEY_FRACTION_DIGITS } from "../portfolio/index.js";
import { candidateKindOf, DEFAULT_ELIGIBILITY_POLICY, type EligibilityPolicy } from "./policy.js";
import type { EligibilityCode, EligibilityReason } from "./reasons.js";

/** What is known about the instrument; null is unknown. */
export type CandidateFacts = Readonly<Omit<InstrumentFacts, "minimumOrder" | "lotSize" | "fees" | "riskLevel" | "horizonMonthsMinimum" | "liquidity" | "faceValue" | "maturityDate"> & {
  minimumOrder: string | null;
  lotSize: string | null;
  fees: Readonly<{ buy: OrderFee; sell: OrderFee }> | null;
  riskLevel: number | null;
  horizonMonthsMinimum: number | null;
  liquidity: Readonly<{ access: "daily" | "periodic" | "at_maturity"; settlementDays: number; lockUpMonths: number }> | null;
  faceValue: string | null;
  maturityDate: string | null;
}>;

export type Candidate = Readonly<{
  id: string;
  assetClass: InstrumentClass;
  symbol: string | null;
  name: string;
  issuer: string | null;
  currency: string;
  status: string;
  /** When somebody looked the facts up; null when nobody did. */
  verifiedOn: string | null;
  facts: CandidateFacts;
  /** The latest usable price; null when there is none. */
  price: Readonly<{ unitPrice: string; asOf: Date }> | null;
}>;

export type Position = Readonly<{
  instrumentId: string;
  assetClass: InstrumentClass;
  issuer: string | null;
  category: string | null;
  valueMinor: bigint;
}>;

export type EligibilityContext = Readonly<{
  evaluatedAt: Date;
  /** The same moment as a date in Jakarta. */
  today: string;
  /** Day on which the money is needed: the date of the goal, or `neededByWithoutGoal`. */
  neededBy: string;
  /** Null when the money is not for one goal. */
  goalStatus: string | null;
  cash: CashGateInput;
  portfolio: Readonly<{
    cashMinor: bigint;
    positions: readonly Position[];
  }>;
  /** From the risk assessment. */
  maxInstrumentRiskLevel: number;
  knowledgeScore: number;
  /** From the settings; shares are percentages. */
  limits: Readonly<{
    maxAssetClassExposure: Readonly<Record<string, string>>;
    maxIssuerExposure: string;
    excludedInstrumentIds: readonly string[];
    excludedIssuers: readonly string[];
  }>;
  /** Patterns in what the user did lately that change what may be recommended. */
  behaviorSignals?: readonly BehaviorSignalType[] | undefined;
}>;

export type EligibilityResult = Readonly<{
  cash: CashGateResult;
  /** What every share is a share of. */
  portfolioValueMinor: bigint;
  candidates: readonly CandidateAssessment[];
}>;

export type CandidateAssessment = Readonly<{
  id: string;
  eligible: boolean;
  /** Everything that rules it out, not only the first. */
  reasons: readonly EligibilityReason[];
  /** Null when a fact or the price is unknown. */
  smallestPurchase: SmallestPurchase | null;
}>;

const CURRENCY = "IDR";
const DAY_MS = 86_400_000;
const WORKING_DAYS_PER_WEEK = 5;

/** One company can fail; a fund keeps its assets with a custodian, and a government bond is only limited as a class. */
export const isSingleCompany = (assetClass: InstrumentClass) => assetClass === "equity" || assetClass === "corporate_bond";

const money = (minor: bigint) => formatDecimal(minor, MONEY_FRACTION_DIGITS);
const later = (one: string, other: string) => one > other ? one : other;

/** First day on which the money of a purchase made today is back; null when nobody knows. */
function moneyBackOn(today: string, { liquidity, maturityDate }: CandidateFacts): string | null {
  if (liquidity === null) return null;
  // Counted in whole weeks, so weekends in between are never forgotten.
  const settlement = Math.ceil(liquidity.settlementDays / WORKING_DAYS_PER_WEEK) * 7;
  const soldOn = addDays(addMonths(today, liquidity.lockUpMonths), settlement);
  return liquidity.access === "at_maturity" && maturityDate !== null ? later(maturityDate, soldOn) : soldOn;
}

/** Judges every candidate against every limit. Nothing here knows about scores, so a good score cannot save one. */
export function evaluateEligibility(
  context: EligibilityContext,
  candidates: readonly Candidate[],
  policy: EligibilityPolicy = DEFAULT_ELIGIBILITY_POLICY,
): EligibilityResult {
  const { today, neededBy, limits, portfolio } = context;
  const cash = evaluateCashBufferGate(context.cash, { floorMonths: policy.emergencyFundFloorMonths });
  const monthsAvailable = wholeMonthsUntil(today, neededBy);
  const excludedIds = new Set(limits.excludedInstrumentIds.map((id) => id.toLowerCase()));
  const excludedIssuers = new Set(limits.excludedIssuers.map(normalizeWords));
  // Money that is ready to be invested counts, even when the ledger does not know about it yet.
  const cashMinor = portfolio.cashMinor > cash.availableCashMinor ? portfolio.cashMinor : cash.availableCashMinor;
  const totalMinor = portfolio.positions.reduce((sum, { valueMinor }) => sum + valueMinor, cashMinor);
  const heldIn = (matches: (position: Position) => boolean) =>
    portfolio.positions.reduce((sum, position) => matches(position) ? sum + position.valueMinor : sum, 0n);

  const hasSignal = (type: BehaviorSignalType) => context.behaviorSignals?.includes(type) ?? false;

  function assess(candidate: Candidate): CandidateAssessment {
    const { assetClass, facts, price, issuer } = candidate;
    const reasons: EligibilityReason[] = [];
    const add = (code: EligibilityCode, actual: string, limit: string | null) => reasons.push({ code, actual, limit });
    const kind = candidateKindOf(candidate);

    if (context.goalStatus !== null && context.goalStatus !== "active") add("goal_not_active", context.goalStatus, "active");
    for (const code of cash.reasons) {
      if (code === "emergency_fund_below_floor") add(code, money(context.cash.emergencyFundCurrentMinor), money(cash.emergencyFundFloorMinor));
      else if (code === "no_investable_cash") add(code, money(cash.baseCashMinor), money(context.cash.committedPurchasesMinor + context.cash.requiredCashBufferMinor));
      // Money in the money market can still be reached, so it may grow beside the emergency fund.
      else if (assetClass !== "money_market_fund") add(code, money(context.cash.emergencyFundCurrentMinor), money(context.cash.emergencyFundTargetMinor));
    }

    if (candidate.status !== "active") add("instrument_not_active", candidate.status, "active");
    if (candidate.currency !== CURRENCY) add("currency_not_supported", candidate.currency, CURRENCY);
    if (!policy.enabledKinds.includes(kind)) add("kind_not_enabled", kind, null);
    if (excludedIds.has(candidate.id.toLowerCase())) add("excluded_instrument", candidate.id, null);
    if (issuer === null) {
      if (isSingleCompany(assetClass) || excludedIssuers.size > 0) add("issuer_unknown", "none", null);
    } else if (excludedIssuers.has(normalizeWords(issuer))) add("excluded_issuer", issuer, null);

    const missing = new Set(findMissingFacts(assetClass, facts));
    if (facts.liquidity?.access === "at_maturity" && facts.maturityDate === null) missing.add("maturityDate");
    if (candidate.verifiedOn === null) add("metadata_unverified", "none", null);
    if (missing.size > 0) add("metadata_incomplete", [...missing].join(","), null);

    if (price === null) add("no_price", "none", null);
    else {
      const maxAgeDays = assetClass === "cash" ? 0 : policy.priceMaxAgeDays[assetClass];
      // One more day, because a price counts from the start of the day it is for.
      const freshness = evaluateFreshnessGate({ asOf: price.asOf, evaluatedAt: context.evaluatedAt, maxAgeMs: (maxAgeDays + 1) * DAY_MS });
      if (freshness.status === "invalid") add("price_from_future", price.asOf.toISOString(), context.evaluatedAt.toISOString());
      if (freshness.status === "stale") add("price_stale", String(Math.floor(freshness.ageMs / DAY_MS)), String(maxAgeDays));
    }

    if (facts.riskLevel !== null && facts.riskLevel > context.maxInstrumentRiskLevel) add("risk_above_limit", String(facts.riskLevel), String(context.maxInstrumentRiskLevel));
    if (hasSignal("budget_drift")) add("budget_drift", "none", null);
    if (hasSignal("risk_drift") && facts.riskLevel !== null && facts.riskLevel >= AGGRESSIVE_RISK_LEVEL) add("risk_drift", String(facts.riskLevel), String(AGGRESSIVE_RISK_LEVEL - 1));
    if (isSingleCompany(assetClass) && context.knowledgeScore < policy.singleCompanyKnowledge) add("knowledge_too_low", String(context.knowledgeScore), String(policy.singleCompanyKnowledge));
    if (facts.horizonMonthsMinimum !== null && facts.horizonMonthsMinimum > monthsAvailable) add("horizon_too_short", String(monthsAvailable), String(facts.horizonMonthsMinimum));
    const backOn = moneyBackOn(today, facts);
    if (backOn !== null && backOn > neededBy) add("not_liquid_in_time", backOn, neededBy);
    if (facts.maturityDate !== null && facts.maturityDate <= today) add("matured", facts.maturityDate, today);

    const smallestPurchase = price === null || facts.minimumOrder === null || facts.lotSize === null || facts.fees === null
      ? null
      : calculateSmallestPurchase({ assetClass, minimumOrder: facts.minimumOrder, lotSize: facts.lotSize, faceValue: facts.faceValue, buyFee: facts.fees.buy }, price.unitPrice);
    if (smallestPurchase !== null && smallestPurchase.totalMinor > cash.availableCashMinor) add("below_minimum_purchase", money(cash.availableCashMinor), money(smallestPurchase.totalMinor));

    // Buying turns cash into the instrument, so only the fee leaves the portfolio. Money that is still short is counted as if it were there.
    const shortMinor = smallestPurchase === null || smallestPurchase.totalMinor <= cash.availableCashMinor ? 0n : smallestPurchase.totalMinor - cash.availableCashMinor;
    const wholeMinor = totalMinor + shortMinor - (smallestPurchase?.feeMinor ?? 0n);
    const checkExposure = (code: EligibilityCode, heldMinor: bigint, limit: string) => {
      const share = shareAboveLimit(heldMinor + (smallestPurchase?.grossMinor ?? 0n), wholeMinor, limit);
      if (share !== null) add(code, share, limit);
    };
    const classLimit = limits.maxAssetClassExposure[assetClass];
    if (classLimit !== undefined) checkExposure("asset_class_exposure", heldIn((position) => position.assetClass === assetClass), classLimit);
    if (isSingleCompany(assetClass) && issuer !== null) {
      const name = normalizeWords(issuer);
      checkExposure("issuer_exposure", heldIn((position) => isSingleCompany(position.assetClass) && position.issuer !== null && normalizeWords(position.issuer) === name), limits.maxIssuerExposure);
    }

    return { id: candidate.id, eligible: reasons.length === 0, reasons, smallestPurchase };
  }

  return { cash, portfolioValueMinor: totalMinor, candidates: candidates.map(assess) };
}
