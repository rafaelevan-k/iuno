import { calculatePortfolioPerformance } from "@iuno/domain/analytics";
import type { Run, Step } from "./simulate.js";

/** What a strategy did with one investor, over some months. Everything but the counts is in percent or percentage points. */
export type Measures = Readonly<{
  /** Decisions that were made. */
  months: number;
  /** Orders that kept to the profile and the limits. Null without any order. */
  suitableOrders: number | null;
  /** Months in which prices alone had pushed a share over its limit. */
  monthsOverLimit: number | null;
  /** How far the portfolio was from its target, on average. */
  targetGap: number | null;
  /** The deepest fall, as a positive number. */
  maxDrawdown: number | null;
  /** Fees for buying, of everything that was put in. */
  tradingCost: number | null;
  /** What the holdings cost a year, on average. It is in their prices already. */
  annualCost: number | null;
  /** Pairs of the same kind that were in the same order as a month before. Null for a strategy without a ranking. */
  rankStability: number | null;
  /** Time-weighted, a year. Null for less than a year. */
  annualReturn: number | null;
}>;

export type MeasureName = Exclude<keyof Measures, "months">;

/** For each measure, whether more is better, and how much is more than chance. */
export const MEASURES: Readonly<Record<MeasureName, Readonly<{ isMoreBetter: boolean; margin: number }>>> = {
  suitableOrders: { isMoreBetter: true, margin: 0 },
  monthsOverLimit: { isMoreBetter: false, margin: 2 },
  targetGap: { isMoreBetter: false, margin: 1 },
  maxDrawdown: { isMoreBetter: false, margin: 1 },
  tradingCost: { isMoreBetter: false, margin: 0.1 },
  annualCost: { isMoreBetter: false, margin: 0.1 },
  rankStability: { isMoreBetter: true, margin: 2 },
  annualReturn: { isMoreBetter: true, margin: 0.5 },
};

const PERCENT = 100;
const average = (values: readonly number[]) => values.length === 0 ? null : values.reduce((total, value) => total + value, 0) / values.length;
const known = (values: readonly (number | null)[]) => values.filter((value): value is number => value !== null);

/** Of everything that was ranked in both, how many pairs kept their order. */
export function countKeptPairs(before: Step["rankings"], after: Step["rankings"]): Readonly<{ kept: number; total: number }> {
  let kept = 0;
  let total = 0;
  for (const [kind, ranking] of Object.entries(after)) {
    const earlier = new Map((before[kind] ?? []).map((id, index) => [id, index]));
    const positions = ranking.flatMap((id) => earlier.get(id) ?? []);
    for (let one = 0; one < positions.length; one += 1) {
      for (let other = one + 1; other < positions.length; other += 1) {
        total += 1;
        if (positions[one]! < positions[other]!) kept += 1;
      }
    }
  }
  return { kept, total };
}

/** Of the days from `from` to `to`, both included; without them, of all. */
export function measure(run: Run, { from = "0000-01-01", to = "9999-12-31" }: Readonly<{ from?: string; to?: string }> = {}): Measures {
  const isInside = (date: string) => date >= from && date <= to;
  const steps = run.steps.filter(({ on }) => isInside(on));
  const days = run.days.filter(({ date }) => isInside(date));
  const first = days[0];
  const opening = first && (run.days.filter(({ date }) => date < first.date).at(-1) ?? { date: first.date, valueMinor: 0n });
  const performance = opening && calculatePortfolioPerformance(opening, days);

  const orders = steps.flatMap((step) => step.orders);
  const deposits = days.reduce((total, { depositsMinor }) => total + depositsMinor, 0n);
  const fees = run.purchases.reduce((total, { boughtOn, feeMinor }) => isInside(boughtOn) ? total + feeMinor : total, 0n);
  const pairs = steps.slice(1).map((step, index) => countKeptPairs(steps[index]!.rankings, step.rankings));
  const total = pairs.reduce((sum, pair) => sum + pair.total, 0);
  return {
    months: steps.length,
    suitableOrders: orders.length === 0 ? null : orders.filter(({ violations }) => violations.length === 0).length / orders.length * PERCENT,
    monthsOverLimit: steps.length === 0 ? null : steps.filter(({ isOverLimit }) => isOverLimit).length / steps.length * PERCENT,
    targetGap: average(known(steps.map(({ targetGap }) => targetGap))),
    maxDrawdown: performance?.maxDrawdown ? Math.abs(performance.maxDrawdown.ratio) * PERCENT : null,
    tradingCost: deposits === 0n ? null : Number(fees) / Number(deposits) * PERCENT,
    annualCost: average(known(steps.map(({ annualCost }) => annualCost))),
    rankStability: total === 0 ? null : pairs.reduce((sum, pair) => sum + pair.kept, 0) / total * PERCENT,
    annualReturn: performance?.annualizedReturn == null ? null : performance.annualizedReturn * PERCENT,
  };
}

export type Comparison = Readonly<{ better: readonly MeasureName[]; worse: readonly MeasureName[] }>;

/** In what `one` did better or worse than `other`, by more than chance. */
export function compare(one: Measures, other: Measures): Comparison {
  const better: MeasureName[] = [];
  const worse: MeasureName[] = [];
  for (const [name, { isMoreBetter, margin }] of Object.entries(MEASURES) as [MeasureName, (typeof MEASURES)[MeasureName]][]) {
    const [value, reference] = [one[name], other[name]];
    if (value === null || reference === null) continue;
    const gained = (value - reference) * (isMoreBetter ? 1 : -1);
    if (gained > margin) better.push(name);
    if (gained < -margin) worse.push(name);
  }
  return { better, worse };
}
