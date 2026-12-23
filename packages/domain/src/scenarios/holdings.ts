import type { InstrumentClass } from "../instruments/index.js";
import { assertNonNegative, roundDivide } from "../internal/assertions.js";
import { calculateRateEffect, type BondTerms } from "../metrics/bonds.js";
import type { MetricFact, MetricGap } from "../metrics/metric.js";
import { SCENARIO_ASSUMPTIONS, type ScenarioParameters } from "./assumptions.js";

export type ScenarioHolding = Readonly<{
  instrumentId: string;
  assetClass: InstrumentClass;
  /** The series of a government bond tells whether it can be traded. */
  symbol: string | null;
  name: string;
  valueMinor: bigint;
  /** Null while nothing is known about its price. */
  price: Readonly<{ unitPrice: string; /** At the latest today. */ pricedOn: string }> | null;
  /** The bond was paid back, so nothing changes its value any more. */
  isRepaid: boolean;
  terms: Readonly<{ couponRate: string | null; couponsPerYear: BondTerms["couponsPerYear"] | null; faceValue: string | null; maturityDate: string | null }>;
}>;

export type RateEffect =
  | { status: "applied"; ratio: number; durationYears: number }
  /** Its value does not follow interest rates. */
  | { status: "unaffected" }
  /** It may well react, but nothing says how much. */
  | { status: "not_modelled" }
  | { status: "unavailable"; gap: MetricGap };

export type HoldingOutcome = {
  instrumentId: string;
  beforeMinor: bigint;
  /** Without the change of interest rates when that is unavailable. */
  afterMinor: bigint;
  marketDropBps: number;
  /** Null when the scenario leaves interest rates alone. */
  rateEffect: RateEffect | null;
};

const SCALE = 1_000_000_000n;
/** Sold and paid back by the government only, at the principal. */
const NON_TRADABLE_SERIES = /^(SBR|ST)\d{3}(-?T\d+)?$/i;

export function isHeldAtPrincipal({ assetClass, symbol, name }: Pick<ScenarioHolding, "assetClass" | "symbol" | "name">): boolean {
  return assetClass === "government_bond" && `${symbol ?? ""} ${name}`.split(/\s+/u).some((word) => NON_TRADABLE_SERIES.test(word));
}

function describeRateEffect(holding: ScenarioHolding, rateChange: number, today: string): RateEffect {
  const { assetClass, price, terms: { couponRate, couponsPerYear, faceValue, maturityDate } } = holding;
  if (assetClass === "cash" || assetClass === "money_market_fund" || holding.isRepaid || isHeldAtPrincipal(holding)) return { status: "unaffected" };
  if (assetClass === "equity" || assetClass === "equity_fund") return { status: "not_modelled" };
  // Funds do not publish what is needed in a form that Iuno keeps.
  if (assetClass === "bond_fund") return { status: "unavailable", gap: { code: "no_source" } };

  const facts = Object.entries({ couponRate, couponsPerYear, maturityDate, faceValue }).flatMap(([fact, value]) => value === null ? [fact as MetricFact] : []);
  if (facts.length > 0) return { status: "unavailable", gap: { code: "missing_facts", facts } };
  if (today >= maturityDate!) return { status: "unavailable", gap: { code: "matured" } };
  if (price === null) return { status: "unavailable", gap: { code: "no_price" } };
  const cleanPercent = (Number(price.unitPrice) / Number(faceValue)) * 100;
  const effect = cleanPercent > 0 ? calculateRateEffect({ couponPercent: Number(couponRate), couponsPerYear: couponsPerYear!, maturityDate: maturityDate! }, cleanPercent, price.pricedOn, rateChange) : null;
  return effect === null ? { status: "unavailable", gap: { code: "not_calculable" } } : { status: "applied", ratio: effect.change, durationYears: effect.durationYears };
}

export function changeHolding(holding: ScenarioHolding, today: string, { rateChangeBps, marketDropBps }: Pick<ScenarioParameters, "rateChangeBps" | "marketDropBps">): HoldingOutcome {
  assertNonNegative(holding.valueMinor, "valueMinor");
  const isFixed = holding.isRepaid || isHeldAtPrincipal(holding);
  // Hundredths of hundredths of a percent, so nothing is lost.
  const drop = isFixed ? 0 : marketDropBps * SCENARIO_ASSUMPTIONS.marketSensitivity[holding.assetClass];
  const rateEffect = rateChangeBps === 0 ? null : describeRateEffect(holding, rateChangeBps / 10_000, today);
  const left = SCALE - (BigInt(drop) * SCALE) / 1_000_000n;
  const rate = rateEffect?.status === "applied" ? BigInt(Math.max(Math.round((1 + rateEffect.ratio) * Number(SCALE)), 0)) : SCALE;
  return {
    instrumentId: holding.instrumentId,
    beforeMinor: holding.valueMinor,
    afterMinor: roundDivide(holding.valueMinor * left * rate, SCALE * SCALE),
    marketDropBps: drop / 100,
    rateEffect,
  };
}
