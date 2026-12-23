import { formatDecimal, parseDecimal } from "../decimal/index.js";
import { candidateKindOf, type Candidate, type CandidateAssessment, type CandidateKind } from "../eligibility/index.js";
import { roundDivide } from "../internal/assertions.js";
import type { MetricType } from "../metrics/index.js";
import { measureForUser, type MeasureGap, type ScoringContext } from "./measures.js";
import { assertUsablePolicy, MEASURE_FRACTION_DIGITS, PERSONAL_MEASURES, SCORE_COMPONENTS, type MeasureName, type MeasureRule, type PersonalMeasure, type RecommendationPolicy, type ScoreComponent } from "./policy.js";

/** Names the rules in this folder; change it when the same input gives another result. */
export const SCORE_FORMULA_VERSION = "score-v1";

/** A metric of the instrument with the stored fact that proves it, or why there is none. */
export type ScoringMetric = Readonly<{ value: string; factId: string }> | Readonly<{ gap: MeasureGap }>;

export type ScoringCandidate = Readonly<{
  candidate: Candidate;
  assessment: CandidateAssessment;
  metrics: ReadonlyMap<MetricType, ScoringMetric>;
}>;

export type MeasureScore = Readonly<{
  measure: MeasureName;
  /** Percentage of its component. */
  weight: number;
  value: string | null;
  /** Null for what was worked out for this user only. */
  factId: string | null;
  gap: MeasureGap | null;
  /** 0 to 100; null without a value. */
  score: string | null;
}>;

export type ComponentScore = Readonly<{
  /** Percentage of the total. */
  weight: number;
  /** 0 to 100. What is unknown earns nothing; null when all of it is. */
  score: string | null;
  completeness: number;
  measures: readonly MeasureScore[];
}>;

export type CandidateScore = Readonly<{
  id: string;
  kind: CandidateKind;
  /** Among the candidates of the same kind only; 1 is the best. */
  rank: number;
  /** Points out of 100. */
  total: string;
  /** The points out of 100 that could be earned with what is known. */
  completeness: string;
  confidence: "low" | "medium" | "high";
  components: Readonly<Record<ScoreComponent, ComponentScore>>;
  policyVersion: string;
  formulaVersion: string;
}>;

const SCORE_FRACTION_DIGITS = 4;
const FULL_SCORE = 100n * 10n ** BigInt(SCORE_FRACTION_DIGITS);

function normalize(value: string, { worst, best }: MeasureRule): bigint {
  const [at, from, to] = [value, worst, best].map((text) => parseDecimal(text, MEASURE_FRACTION_DIGITS)) as [bigint, bigint, bigint];
  const direction = to > from ? 1n : -1n;
  const [progress, distance] = [(at - from) * direction, (to - from) * direction];
  if (progress <= 0n) return 0n;
  return progress >= distance ? FULL_SCORE : roundDivide(progress * FULL_SCORE, distance);
}

const isPersonal = (measure: MeasureName): measure is PersonalMeasure => measure in PERSONAL_MEASURES;

function scoreOne({ candidate, assessment, metrics }: ScoringCandidate, context: ScoringContext, policy: RecommendationPolicy) {
  // A score says how good something is, never whether it is allowed.
  if (!assessment.eligible || assessment.id !== candidate.id) throw new RangeError(`candidate ${candidate.id} was not let through`);
  const kind = candidateKindOf(candidate);
  const rules = policy.measures[kind];
  if (rules === undefined) throw new RangeError(`policy ${policy.version} has no measures for ${kind}`);
  const personal = measureForUser(candidate, context, policy.periodicAccessDays);

  // Hundredths of a point, so nothing is rounded before the end.
  let earned = 0n;
  let known = 0;
  const scoreComponent = (component: ScoreComponent): ComponentScore => {
    const weight = policy.weights[component];
    let componentEarned = 0n;
    let completeness = 0;
    const measures = rules[component].map((rule): MeasureScore => {
      const { measure } = rule;
      const input: Readonly<{ value: string; factId?: string }> | Readonly<{ gap: MeasureGap }> = isPersonal(measure) ? personal[measure] : metrics.get(measure) ?? { gap: "not_calculated" };
      if ("gap" in input) return { measure, weight: rule.weight, value: null, factId: null, gap: input.gap, score: null };
      const score = normalize(input.value, rule);
      componentEarned += BigInt(rule.weight) * score;
      completeness += rule.weight;
      return { measure, weight: rule.weight, value: input.value, factId: input.factId ?? null, gap: null, score: formatDecimal(score, SCORE_FRACTION_DIGITS) };
    });
    earned += BigInt(weight) * componentEarned;
    known += weight * completeness;
    return { weight, score: completeness === 0 ? null : formatDecimal(roundDivide(componentEarned, 100n), SCORE_FRACTION_DIGITS), completeness, measures };
  };
  const components = Object.fromEntries(SCORE_COMPONENTS.map((component) => [component, scoreComponent(component)])) as Record<ScoreComponent, ComponentScore>;

  const { high, medium } = policy.confidence;
  return {
    id: candidate.id,
    kind,
    earned,
    known,
    score: {
      total: formatDecimal(roundDivide(earned, 10_000n), SCORE_FRACTION_DIGITS),
      completeness: formatDecimal(BigInt(known), 2),
      confidence: known >= high * 100 ? "high" : known >= medium * 100 ? "medium" : "low",
      components,
      policyVersion: policy.version,
      formulaVersion: SCORE_FORMULA_VERSION,
    } as const,
  };
}

const compareText = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;

/**
 * Scores candidates that were let through and ranks them within their kind;
 * the total of a share says nothing next to that of a money market fund. The
 * same input always gives the same output, in the same order: by kind, then by
 * points, then by how much is known, and then by ID.
 */
export function scoreCandidates(candidates: readonly ScoringCandidate[], context: ScoringContext, policy: RecommendationPolicy): CandidateScore[] {
  assertUsablePolicy(policy);
  const scored = candidates.map((candidate) => scoreOne(candidate, context, policy))
    .sort((left, right) => compareText(left.kind, right.kind) || (left.earned === right.earned ? 0 : left.earned > right.earned ? -1 : 1) || right.known - left.known || compareText(left.id, right.id));
  const ranks = new Map<CandidateKind, number>();
  return scored.map(({ id, kind, score }) => {
    const rank = (ranks.get(kind) ?? 0) + 1;
    ranks.set(kind, rank);
    return { id, kind, rank, ...score };
  });
}
