import { parseDecimal } from "../decimal/index.js";
import { isSingleCompany, type Candidate, type EligibilityContext, type EligibilityResult, type Position } from "../eligibility/index.js";
import type { InstrumentClass } from "../instruments/index.js";
import { normalizeWords } from "../internal/words.js";
import type { Order } from "./orders.js";
import type { PlanConstraint } from "./rules.js";

export type TargetAllocation = Readonly<Partial<Record<InstrumentClass, string>>>;
export type ExposureLimits = Pick<EligibilityContext["limits"], "maxAssetClassExposure" | "maxIssuerExposure">;
export type SizedOrder = Readonly<{ candidate: Candidate; order: Order }>;

const LIMIT_FRACTION_DIGITS = 2;
const WHOLE_LIMIT = 100n * 10n ** BigInt(LIMIT_FRACTION_DIGITS);
const TARGET_FRACTION_DIGITS = 4;
const WHOLE_TARGET = 100n * 10n ** BigInt(TARGET_FRACTION_DIGITS);

const sumOf = <Item>(items: Iterable<Item>, value: (item: Item) => bigint) => {
  let sum = 0n;
  for (const item of items) sum += value(item);
  return sum;
};

/** Until the emergency fund is full, all new money stays within reach. */
export const targetWhileSaving = ({ emergencyFundGapMinor }: Pick<EligibilityResult["cash"], "emergencyFundGapMinor">, target: TargetAllocation): TargetAllocation =>
  emergencyFundGapMinor > 0n ? { money_market_fund: "100" } : target;

/** The money and the holdings against which a plan is measured. */
export type Situation = Readonly<{
  cashMinor: bigint;
  /** Whether the target has a place for this class at all. */
  isWanted: (assetClass: InstrumentClass) => boolean;
  /** The first limit that these orders together would break. */
  findBrokenLimit: (orders: readonly SizedOrder[]) => PlanConstraint | null;
  /**
   * How much nearer to the target these orders bring the portfolio; negative
   * when they lead away from it. The distance is the sum of the squares of what
   * every class is short of or over its target and of the cash that lies idle.
   */
  measureProgress: (orders: readonly SizedOrder[]) => bigint;
}>;

export type SituationInput = Readonly<{
  screening: Pick<EligibilityResult, "cash" | "portfolioValueMinor">;
  positions: readonly Position[];
  limits: ExposureLimits;
  targetAllocation: TargetAllocation;
}>;

/** `extraMinor` is money that is not there yet. */
export function describeSituation({ screening, positions, limits, targetAllocation }: SituationInput, extraMinor = 0n): Situation {
  const cashMinor = screening.cash.investableCashMinor + extraMinor;
  const portfolioValueMinor = screening.portfolioValueMinor + extraMinor;
  const maxIssuerExposure = parseDecimal(limits.maxIssuerExposure, LIMIT_FRACTION_DIGITS);
  const heldInClass = (assetClass: InstrumentClass) => sumOf(positions, (position) => position.assetClass === assetClass ? position.valueMinor : 0n);
  const targetOf = (assetClass: InstrumentClass) => (portfolioValueMinor * parseDecimal(targetAllocation[assetClass] ?? "0", TARGET_FRACTION_DIGITS)) / WHOLE_TARGET;

  const classes = new Map<InstrumentClass, { heldMinor: bigint; shortMinor: bigint; limit: bigint }>();
  function classOf(assetClass: InstrumentClass) {
    const known = classes.get(assetClass);
    if (known !== undefined) return known;
    const heldMinor = heldInClass(assetClass);
    const described = { heldMinor, shortMinor: targetOf(assetClass) - heldMinor, limit: parseDecimal(limits.maxAssetClassExposure[assetClass] ?? "100", LIMIT_FRACTION_DIGITS) };
    classes.set(assetClass, described);
    return described;
  }

  const issuers = new Map<string, bigint>();
  function heldFrom(issuer: string) {
    const known = issuers.get(issuer);
    if (known !== undefined) return known;
    const heldMinor = sumOf(positions, (position) => isSingleCompany(position.assetClass) && position.issuer !== null && normalizeWords(position.issuer) === issuer ? position.valueMinor : 0n);
    issuers.set(issuer, heldMinor);
    return heldMinor;
  }

  // Only the money of this plan can lie idle; what is kept as a buffer has a purpose.
  const spareCashMinor = portfolioValueMinor - sumOf(positions, ({ valueMinor }) => valueMinor) - targetOf("cash");
  const idleMinor = spareCashMinor < 0n ? 0n : spareCashMinor < cashMinor ? spareCashMinor : cashMinor;

  const addUp = <Key>(orders: readonly SizedOrder[], keyOf: (candidate: Candidate) => Key | null) => {
    const sums = new Map<Key, bigint>();
    for (const { candidate, order } of orders) {
      const key = keyOf(candidate);
      if (key !== null) sums.set(key, (sums.get(key) ?? 0n) + order.grossMinor);
    }
    return sums;
  };

  return {
    cashMinor,
    isWanted: (assetClass) => parseDecimal(targetAllocation[assetClass] ?? "0", TARGET_FRACTION_DIGITS) > 0n,
    findBrokenLimit(orders) {
      if (sumOf(orders, ({ order }) => order.totalMinor) > cashMinor) return "cash";
      // Buying turns cash into something else, so only the fees leave the portfolio.
      const wholeMinor = portfolioValueMinor - sumOf(orders, ({ order }) => order.feeMinor);
      const isTooMuch = (valueMinor: bigint, limit: bigint) => limit < WHOLE_LIMIT && valueMinor * WHOLE_LIMIT > limit * wholeMinor;
      for (const [assetClass, boughtMinor] of addUp(orders, (candidate) => candidate.assetClass)) {
        const { heldMinor, limit } = classOf(assetClass);
        if (isTooMuch(heldMinor + boughtMinor, limit)) return "asset_class_exposure";
      }
      for (const [issuer, boughtMinor] of addUp(orders, ({ assetClass, issuer: name }) => isSingleCompany(assetClass) && name !== null ? normalizeWords(name) : null)) {
        if (isTooMuch(heldFrom(issuer) + boughtMinor, maxIssuerExposure)) return "issuer_exposure";
      }
      return null;
    },
    measureProgress(orders) {
      const investedMinor = sumOf(orders, ({ order }) => order.grossMinor);
      // before² − after² for every class, and for the cash that lies idle.
      let progress = investedMinor * (2n * idleMinor - investedMinor);
      for (const [assetClass, boughtMinor] of addUp(orders, (candidate) => candidate.assetClass)) progress += boughtMinor * (2n * classOf(assetClass).shortMinor - boughtMinor);
      return progress;
    },
  };
}
