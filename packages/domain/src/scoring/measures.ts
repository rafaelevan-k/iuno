import { formatDecimal, parseDecimal } from "../decimal/index.js";
import { isSingleCompany, type Candidate, type Position } from "../eligibility/index.js";
import { calculateOrderFee, type InstrumentClass } from "../instruments/index.js";
import { addMonths, daysBetween, wholeMonthsUntil } from "../internal/calendar.js";
import { normalizeWords } from "../internal/words.js";
import type { MetricGap } from "../metrics/index.js";
import { MEASURE_FRACTION_DIGITS, type PersonalMeasure } from "./policy.js";

export type MeasureGap = MetricGap["code"] | "no_target" | "not_calculated";
export type Measured = Readonly<{ value: string }> | Readonly<{ gap: MeasureGap }>;

export type ScoringContext = Readonly<{
  /** Date in Jakarta. */
  today: string;
  /** Day on which the money is needed. */
  neededBy: string;
  /** Percentages per asset class of the goal, or of all goals together. Null without any. */
  targetAllocation: Readonly<Partial<Record<InstrumentClass, string>>> | null;
  /** From the screening, so that both speak of the same shares. */
  portfolioValueMinor: bigint;
  investableCashMinor: bigint;
  positions: readonly Position[];
  maxInstrumentRiskLevel: number;
}>;

const PERCENT = 100n * 10n ** BigInt(MEASURE_FRACTION_DIGITS);
const unknown = (gap: MeasureGap): Measured => ({ gap });
const known = (value: bigint | number): Measured => ({ value: typeof value === "bigint" ? formatDecimal(value, MEASURE_FRACTION_DIGITS) : String(value) });
const later = (one: string, other: string) => one > other ? one : other;

function daysToCash({ liquidity, maturityDate }: Candidate["facts"], today: string, periodicAccessDays: number): number | null {
  if (liquidity === null) return null;
  const { access, lockUpMonths, settlementDays } = liquidity;
  const lockedUntil = addMonths(today, lockUpMonths);
  if (access === "at_maturity") return maturityDate === null ? null : daysBetween(today, later(maturityDate, lockedUntil)) + settlementDays;
  return daysBetween(today, lockedUntil) + settlementDays + (access === "periodic" ? periodicAccessDays : 0);
}

/** Everything about this candidate that depends on who asks. `docs/scoring.md` explains each of them. */
export function measureForUser(candidate: Candidate, context: ScoringContext, periodicAccessDays: number): Record<PersonalMeasure, Measured> {
  const { assetClass, facts, issuer } = candidate;
  const { today, neededBy, targetAllocation, portfolioValueMinor, investableCashMinor: amount } = context;
  const shareOf = (matches: (position: Position) => boolean) => {
    const heldMinor = context.positions.reduce((sum, position) => matches(position) ? sum + position.valueMinor : sum, 0n);
    return portfolioValueMinor === 0n ? 0n : (heldMinor * PERCENT) / portfolioValueMinor;
  };
  const sameWords = (left: string | null, right: string) => left !== null && normalizeWords(left) === normalizeWords(right);

  function classNeed(): Measured {
    if (targetAllocation === null) return unknown("no_target");
    const target = parseDecimal(targetAllocation[assetClass] ?? "0", MEASURE_FRACTION_DIGITS);
    return known(target === 0n ? 0n : ((target - shareOf((position) => position.assetClass === assetClass)) * PERCENT) / target);
  }

  const minimumMonths = facts.horizonMonthsMinimum;
  const days = daysToCash(facts, today, periodicAccessDays);
  const [from, to] = facts.maturityDate !== null && facts.maturityDate > neededBy ? [neededBy, facts.maturityDate] : [facts.maturityDate, neededBy];
  return {
    class_need: classNeed(),
    // Twice the least time is plenty, and something without a least time always has it.
    horizon_headroom: minimumMonths === null ? unknown("missing_facts") : known(minimumMonths === 0 ? 2n * PERCENT : (BigInt(wholeMonthsUntil(today, neededBy)) * PERCENT) / BigInt(minimumMonths)),
    maturity_gap: from === null ? unknown("missing_facts") : known(wholeMonthsUntil(from, to)),
    risk_margin: facts.riskLevel === null ? unknown("missing_facts") : known(context.maxInstrumentRiskLevel - facts.riskLevel),
    days_to_cash: days === null ? unknown("missing_facts") : known(days),
    instrument_share: known(shareOf(({ instrumentId }) => instrumentId === candidate.id)),
    // The shares and bonds of one company fall together; the funds of one manager do not hold the same things.
    issuer_share: issuer === null ? unknown("missing_facts") : known(shareOf((position) => sameWords(position.issuer, issuer) && isSingleCompany(position.assetClass) === isSingleCompany(assetClass))),
    category_share: facts.category === null ? unknown("missing_facts") : known(shareOf((position) => position.assetClass === assetClass && sameWords(position.category, String(facts.category)))),
    round_trip_cost: facts.fees === null ? unknown("missing_facts") : amount === 0n ? unknown("depends_on_amount") : known(((calculateOrderFee(facts.fees.buy, amount) + calculateOrderFee(facts.fees.sell, amount)) * PERCENT) / amount),
  };
}
