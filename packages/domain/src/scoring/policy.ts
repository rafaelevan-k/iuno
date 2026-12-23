import { parseDecimal } from "../decimal/index.js";
import type { CandidateKind, EligibilityPolicy } from "../eligibility/index.js";
import { METRIC_UNITS, type MetricType } from "../metrics/index.js";

export const SCORE_COMPONENTS = ["goalFit", "riskFit", "liquidityFit", "diversificationBenefit", "quality", "costEfficiency"] as const;
export type ScoreComponent = (typeof SCORE_COMPONENTS)[number];

/** What is worked out for this user and this moment, with its unit. The other measures are metrics of the instrument. */
export const PERSONAL_MEASURES = {
  class_need: "percent",
  horizon_headroom: "percent",
  maturity_gap: "months",
  risk_margin: "levels",
  days_to_cash: "days",
  instrument_share: "percent",
  issuer_share: "percent",
  category_share: "percent",
  round_trip_cost: "percent",
} as const;
export type PersonalMeasure = keyof typeof PERSONAL_MEASURES;
export type MeasureName = PersonalMeasure | MetricType;
export const MEASURE_NAMES = [...Object.keys(PERSONAL_MEASURES), ...Object.keys(METRIC_UNITS)] as MeasureName[];

/** `worst` and everything beyond it scores 0, `best` and beyond 100, and in between it is a straight line. */
export type MeasureRule = Readonly<{ measure: MeasureName; weight: number; worst: string; best: string }>;

export type RecommendationPolicy = Readonly<{
  version: string;
  /** Percentages that add up to 100. */
  weights: Readonly<Record<ScoreComponent, number>>;
  /** Per kind, because the same number means something else for another kind. */
  measures: Readonly<Partial<Record<CandidateKind, Readonly<Record<ScoreComponent, readonly MeasureRule[]>>>>>;
  /** Percentage of the weight that has to be known. */
  confidence: Readonly<{ medium: number; high: number }>;
  /** Days between two chances to sell something that cannot be sold every day. */
  periodicAccessDays: number;
  eligibility: EligibilityPolicy;
  /** For someone who did not choose their own; percentages. */
  exposureLimits: Readonly<{ maxAssetClassExposure: Readonly<Record<string, string>>; maxIssuerExposure: string }>;
}>;

export const MEASURE_FRACTION_DIGITS = 4;

/** These follow from how much the price rose before, which says little about what comes next. */
export const PAST_RETURN_MEASURES: ReadonlySet<MeasureName> = new Set(["return_1y", "return_3y", "return_5y", "excess_return_1y", "excess_return_3y", "positive_months_3y"]);
/** The most points out of 100 that they may decide together. */
export const MAX_PAST_RETURN_POINTS = 10;

const isPercentage = (value: number) => Number.isInteger(value) && value >= 0 && value <= 100;
const isCount = (value: number) => Number.isSafeInteger(value) && value >= 0;
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** Why this policy cannot be used; empty when it can. */
export function findPolicyProblems(policy: RecommendationPolicy): string[] {
  const { weights, measures, confidence, eligibility, exposureLimits } = policy;
  const problems: string[] = [];
  const require = (holds: boolean, problem: string) => { if (!holds) problems.push(problem); };

  require(policy.version.trim() !== "", "the version needs a name");
  require(SCORE_COMPONENTS.every((component) => isPercentage(weights[component])), "every weight is a whole percentage");
  require(sum(SCORE_COMPONENTS.map((component) => weights[component])) === 100, "the weights add up to 100");
  require(isPercentage(confidence.medium) && isPercentage(confidence.high) && confidence.medium < confidence.high, "medium confidence takes less than high confidence");
  require(isCount(policy.periodicAccessDays), "periodicAccessDays is a number of days");
  require(isCount(eligibility.emergencyFundFloorMonths), "emergencyFundFloorMonths is a number of months");
  require(isPercentage(eligibility.singleCompanyKnowledge), "singleCompanyKnowledge is a score");
  require(Object.values(eligibility.priceMaxAgeDays).every(isCount), "priceMaxAgeDays are numbers of days");
  require([...Object.values(exposureLimits.maxAssetClassExposure), exposureLimits.maxIssuerExposure].every((share) => Number(share) >= 0 && Number(share) <= 100), "exposure limits are percentages");

  for (const kind of eligibility.enabledKinds) {
    const rules = measures[kind];
    if (rules === undefined) {
      problems.push(`${kind} is enabled but has no measures`);
      continue;
    }
    const all = SCORE_COMPONENTS.flatMap((component) => rules[component].map((rule) => ({ ...rule, component })));
    for (const component of SCORE_COMPONENTS) {
      const own = rules[component].map(({ weight }) => weight);
      require(own.every((weight) => isPercentage(weight) && weight > 0) && sum(own) === 100, `the measures of ${kind}.${component} add up to 100`);
    }
    require(new Set(all.map(({ measure }) => measure)).size === all.length, `a measure of ${kind} counts more than once`);
    for (const { measure, worst, best } of all) require(parseDecimal(worst, MEASURE_FRACTION_DIGITS) !== parseDecimal(best, MEASURE_FRACTION_DIGITS), `the worst and the best ${measure} of ${kind} differ`);
    const pastReturns = sum(all.filter(({ measure }) => PAST_RETURN_MEASURES.has(measure)).map(({ component, weight }) => weights[component] * weight));
    require(pastReturns <= MAX_PAST_RETURN_POINTS * 100, `past returns decide more than ${MAX_PAST_RETURN_POINTS} points of ${kind}`);
  }
  return problems;
}

export function assertUsablePolicy(policy: RecommendationPolicy): void {
  const problems = findPolicyProblems(policy);
  if (problems.length > 0) throw new RangeError(`policy ${policy.version} cannot be used: ${problems.join("; ")}`);
}
