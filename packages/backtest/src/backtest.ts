import type { RecommendationPolicy, ScoreComponent } from "@iuno/domain/scoring";
import { addMonths } from "@iuno/domain/goals";
import { laterOf, momentOn } from "./days.js";
import type { Investor } from "./investor.js";
import { INVESTORS } from "./investors.js";
import { PointInTimeMarket, type MarketSource, type SourceGap } from "./market.js";
import { compare, countKeptPairs, measure, type Comparison, type Measures } from "./measures.js";
import { simulate, type Run } from "./simulate.js";
import { BASELINES, followPolicy } from "./strategies.js";
import { chooseBest, conclude, listFolds, walkForward, type FoldResult, type Outcome, type Runs } from "./walk-forward.js";
import { listVariants } from "./weights.js";

export type BacktestOptions = Readonly<{
  policy: RecommendationPolicy;
  investors: readonly Investor[];
  /** First month with a decision; prices from before it are history to judge by. */
  from: string;
  to: string;
  /** Percentage points by which every weight is tried heavier and lighter. */
  weightSteps: readonly number[];
  trainMonths: number;
  testMonths: number;
}>;

export const DEFAULTS = { investors: INVESTORS, weightSteps: [-10, -5, 5, 10], trainMonths: 60, testMonths: 12 } as const satisfies Partial<BacktestOptions>;

export type MarketDescription = Pick<MarketSource, "origin" | "name" | "gaps" | "from" | "to"> & Readonly<{
  /** Instruments that had looked-up facts at some time, per class. */
  instruments: Readonly<Record<string, number>>;
  /** Of those, how many were not for sale anymore at the end, without counting bonds, which always end. */
  ended: number;
}>;

export type MarketRuns = Readonly<{ market: MarketDescription; /** One per investor, in their order. */ strategies: readonly Readonly<{ id: string; runs: readonly Run[] }>[] }>;

function describe(source: MarketSource, to: string): MarketDescription {
  const { origin, name, gaps, from } = source;
  const known = new PointInTimeMarket(source).at(momentOn(to, 23)).listings().filter(({ verifiedOn }) => verifiedOn !== null);
  const instruments: Record<string, number> = {};
  for (const { assetClass } of known) instruments[assetClass] = (instruments[assetClass] ?? 0) + 1;
  return { origin, name, gaps, from, to, instruments, ended: known.filter(({ status, assetClass }) => status !== "active" && !assetClass.endsWith("_bond")).length };
}

/** Every strategy with every investor in one market. `onRun` is called after each. */
export function runMarket(source: MarketSource, { policy, investors, from, to, weightSteps }: BacktestOptions, onRun: () => void = () => {}): MarketRuns {
  const market = new PointInTimeMarket(source);
  const strategies = [followPolicy(policy), ...BASELINES, ...listVariants(policy, weightSteps).variants.map((variant) => followPolicy(variant.policy))];
  return {
    market: describe(source, to),
    strategies: strategies.map((strategy) => ({
      id: strategy.id,
      runs: investors.map((investor) => {
        const run = simulate(market, { investor, strategy, limits: policy.exposureLimits, from: laterOf(from, source.from), to });
        onRun();
        return run;
      }),
    })),
  };
}

export const countRuns = ({ policy, investors, weightSteps }: Pick<BacktestOptions, "policy" | "investors" | "weightSteps">) => (1 + BASELINES.length + listVariants(policy, weightSteps).variants.length) * investors.length;

/** The middle one, and the lowest and the highest, over all markets. */
export type Spread = Readonly<{ middle: number; lowest: number; highest: number }>;
export type SpreadMeasures = Readonly<Record<keyof Measures, Spread | null>>;

export type Limitation = SourceGap | "synthetic" | "few_months" | "few_instruments" | "nothing_ended" | "one_market" | "made_up_investors";

export type BacktestReport = Readonly<{
  policyVersion: string;
  from: string;
  to: string;
  months: number;
  markets: readonly MarketDescription[];
  results: readonly Readonly<{ investor: string; strategies: readonly Readonly<{ name: string; measures: SpreadMeasures }>[] }>[];
  sensitivity: readonly Readonly<{
    component: ScoreComponent;
    points: number;
    weights: RecommendationPolicy["weights"];
    /** Of all pairs in the same month, how many are in the order that the current weights give. */
    sameOrder: number | null;
    /** Months in which something else was bought. */
    otherPurchases: number;
    comparison: Readonly<Record<keyof Comparison, number>>;
  }>[];
  refused: ReturnType<typeof listVariants>["refused"];
  folds: readonly FoldResult[];
  final: ReturnType<typeof chooseBest>;
  outcome: Outcome;
  /** Only when other weights are worth proposing. */
  proposal: RecommendationPolicy | null;
  limitations: readonly Limitation[];
}>;

/** Fewer decisions than this say more about their time than about the weights. */
const ENOUGH_MONTHS = 60;
/** With fewer to choose from, the order hardly matters. */
const ENOUGH_INSTRUMENTS = 5;
const PERCENT = 100;

function spread(values: readonly (number | null)[]): Spread | null {
  const sorted = values.filter((value): value is number => value !== null).sort((left, right) => left - right);
  if (sorted.length === 0) return null;
  const half = sorted.length >> 1;
  return { middle: sorted.length % 2 === 1 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2, lowest: sorted[0]!, highest: sorted.at(-1)! };
}

const spreadOf = (all: readonly Measures[]) => Object.fromEntries((Object.keys(all[0]!) as (keyof Measures)[]).map((name) => [name, spread(all.map((measures) => measures[name]))])) as SpreadMeasures;

function findLimitations(markets: readonly MarketDescription[], months: number): Limitation[] {
  const isSynthetic = markets.some(({ origin }) => origin === "synthetic");
  return [
    ...(isSynthetic ? ["synthetic"] as const : []),
    ...(!isSynthetic && markets.length === 1 ? ["one_market"] as const : []),
    ...(months < ENOUGH_MONTHS ? ["few_months"] as const : []),
    ...(markets.some(({ instruments }) => Object.values(instruments).some((count) => count < ENOUGH_INSTRUMENTS) || Object.keys(instruments).length === 0) ? ["few_instruments"] as const : []),
    ...(markets.some(({ ended }) => ended === 0) ? ["nothing_ended"] as const : []),
    ...new Set(markets.flatMap(({ gaps }) => gaps)),
    "made_up_investors",
  ];
}

/** Brings the runs of all markets together. */
export function summarize(markets: readonly MarketRuns[], { policy, investors, from, to, weightSteps, trainMonths, testMonths }: BacktestOptions): BacktestReport {
  const first = markets[0];
  if (first === undefined) throw new RangeError("a backtest needs a market");
  const runsOf = (id: string): Runs => ({ strategyId: id, runs: markets.flatMap(({ strategies }) => strategies.find((strategy) => strategy.id === id)!.runs) });
  const current = runsOf(policy.version);
  const { variants, refused } = listVariants(policy, weightSteps);
  const variantRuns = variants.map((variant) => runsOf(variant.policy.version));
  const months = Math.min(...current.runs.map(({ steps }) => steps.length));
  const start = first.strategies[0]!.runs[0]!.days[0]?.date ?? from;

  const folds = walkForward(current, variantRuns, listFolds(`${start.slice(0, 7)}-01`, to, { trainMonths, testMonths }));
  const final = chooseBest(current, variantRuns, { from, to });
  const origin = markets.some(({ market }) => market.origin === "synthetic") ? "synthetic" : "recorded";
  const outcome = conclude(origin, folds, final, policy.version);
  return {
    policyVersion: policy.version, from: start, to, months,
    markets: markets.map(({ market }) => market),
    results: investors.map(({ name }, index) => ({
      investor: name,
      strategies: [followPolicy(policy), ...BASELINES].map((strategy) => ({
        name: strategy.name,
        measures: spreadOf(markets.map(({ strategies }) => measure(strategies.find(({ id }) => id === strategy.id)!.runs[index]!))),
      })),
    })),
    sensitivity: variants.map(({ component, points, policy: { weights } }, position) => {
      const { runs } = variantRuns[position]!;
      const steps = runs.flatMap((run, index) => run.steps.map((step, month) => ({ own: step, reference: current.runs[index]!.steps[month]! })));
      const pairs = steps.map(({ own, reference }) => countKeptPairs(reference.rankings, own.rankings));
      const total = pairs.reduce((sum, pair) => sum + pair.total, 0);
      const boughtIn = (step: Run["steps"][number]) => step.orders.map(({ instrumentId }) => instrumentId).sort().join(" ");
      const comparisons = runs.map((run, index) => compare(measure(run), measure(current.runs[index]!)));
      return {
        component, points, weights,
        sameOrder: total === 0 ? null : pairs.reduce((sum, pair) => sum + pair.kept, 0) / total * PERCENT,
        otherPurchases: steps.length === 0 ? 0 : steps.filter(({ own, reference }) => boughtIn(own) !== boughtIn(reference)).length / steps.length * PERCENT,
        comparison: { better: comparisons.reduce((sum, { better }) => sum + better.length, 0), worse: comparisons.reduce((sum, { worse }) => sum + worse.length, 0) },
      };
    }),
    refused, folds, final, outcome,
    proposal: outcome.proposed === null ? null : variants.find((variant) => variant.policy.version === outcome.proposed)!.policy,
    limitations: findLimitations(markets.map(({ market }) => market), months),
  };
}

/** One market after the other. Several at once is up to the caller. */
export function runBacktest(sources: readonly MarketSource[], options: BacktestOptions): BacktestReport {
  return summarize(sources.map((source) => runMarket(source, options)), options);
}

/** A backtest starts when there is some history to judge by. */
export const startAfterHistory = (source: MarketSource, years: number) => addMonths(source.from, 12 * years);
