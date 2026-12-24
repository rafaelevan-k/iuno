import { isWithinReach, planAllocation, targetWhileSaving, type AllocationPlan, type TargetAllocation } from "../allocation/index.js";
import { parseDecimal } from "../decimal/index.js";
import { evaluateEligibility, type Candidate, type EligibilityContext, type EligibilityResult } from "../eligibility/index.js";
import type { InstrumentClass } from "../instruments/index.js";
import { addMonths } from "../internal/calendar.js";
import type { MetricType } from "../metrics/index.js";
import { scoreCandidates, type CandidateScore, type RecommendationPolicy, type ScoringMetric } from "../scoring/index.js";
import { reviewHoldings, type Holding, type HoldingReview } from "./holdings.js";
import { BASELINE_VALID_MONTHS, BEHAVIOR_HOLDS, DATA_GAPS, DECISION_FORMULA_VERSION, MAX_ALTERNATIVES, REVIEW_AFTER_MONTHS, type RecommendationAction } from "./rules.js";

export type DecisionCandidate = Omit<Candidate, "price"> & Readonly<{
  /** `isFlagged` when it looked unusual and was recorded all the same. */
  price: Readonly<{ unitPrice: string; asOf: Date; isFlagged: boolean }> | null;
}>;

export type DecisionInput = Readonly<{
  context: Omit<EligibilityContext, "portfolio"> & Readonly<{ portfolio: Readonly<{ cashMinor: bigint; positions: readonly Holding[] }> }>;
  /** Classes that the user asked about; null for all of them. */
  assetClasses: readonly InstrumentClass[] | null;
  candidates: readonly DecisionCandidate[];
  /** At least of every candidate that is let through. */
  metrics: ReadonlyMap<string, ReadonlyMap<MetricType, ScoringMetric>>;
  targetAllocation: TargetAllocation;
  monthlyContributionMinor: bigint;
  /** Deposits are missing from the ledger, so the shares of the portfolio are too. */
  isCashIncomplete: boolean;
  /** Since when the financial baseline holds. */
  baselineSince: string;
}>;

export type ConfidenceLevel = "low" | "medium" | "high";
export type ConfidenceReason =
  | "score_incomplete"
  | "price_flagged"
  | "candidates_unjudged"
  | "holdings_without_price"
  | "cash_incomplete"
  | "baseline_old"
  /** Nothing was missing. */
  | "complete";

export type HoldReason = "target_reached" | "no_target" | "nothing_suits";

export type Decision = Readonly<{
  action: RecommendationAction;
  /** Only for `HOLD`. */
  holdReason: HoldReason | null;
  screening: EligibilityResult;
  /** Of every candidate that was let through. */
  scores: readonly CandidateScore[];
  /** Has purchases for `CONSIDER_BUY` only. */
  plan: AllocationPlan;
  /** What the plan works towards: the given target, unless the emergency fund comes first. */
  targetAllocation: TargetAllocation;
  /** What would fit but is not for now; only for `WATCH`. */
  watched: readonly Readonly<{ candidateId: string; reason: "score_incomplete" | "saving_takes_too_long" }>[];
  reviews: readonly HoldingReview[];
  /** Something suits, and only a pattern in what the user did lately holds it back. */
  isHeldBack: boolean;
  /** What would suit the target as far as anybody knows, but could not be judged. */
  unjudged: readonly string[];
  /** Let through as well and wanted, the best of each kind first. */
  alternatives: readonly string[];
  confidence: Readonly<{ level: ConfidenceLevel; reasons: readonly ConfidenceReason[] }>;
  /** Day on which to look at this again at the latest. */
  reviewOn: string;
  /** Until when the prices behind it are current; null when it uses none. */
  freshUntil: Date | null;
  /** The oldest and the newest price that was used. */
  pricesFrom: Readonly<{ oldest: Date; newest: Date }> | null;
  formulaVersion: string;
}>;

const DAY_MS = 86_400_000;
const TARGET_FRACTION_DIGITS = 4;
const LEVELS: readonly ConfidenceLevel[] = ["low", "medium", "high"];

const compareText = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;

function rangeOf(moments: readonly Date[]) {
  if (moments.length === 0) return null;
  const times = moments.map((moment) => moment.getTime());
  return { oldest: new Date(Math.min(...times)), newest: new Date(Math.max(...times)) };
}

/** Buys only what is known well enough; what falls away is returned as `watched`. */
function planPurchases(input: DecisionInput, screening: EligibilityResult, scores: readonly CandidateScore[], targetAllocation: TargetAllocation) {
  const { candidates, context: { portfolio, limits }, monthlyContributionMinor } = input;
  const planWith = (isUsed: (id: string) => boolean) => planAllocation({
    screening: { ...screening, candidates: screening.candidates.filter(({ id }) => isUsed(id)) },
    candidates: candidates.filter(({ id }) => isUsed(id)),
    scores: scores.filter(({ id }) => isUsed(id)),
    positions: portfolio.positions,
    limits,
    targetAllocation,
    monthlyContributionMinor,
  });
  const uncertain = new Set(scores.filter(({ confidence }) => confidence === "low").map(({ id }) => id));
  const best = planWith(() => true);
  const doubtful = best.purchases.filter(({ candidateId }) => uncertain.has(candidateId)).map(({ candidateId }) => candidateId);
  if (doubtful.length === 0) return { plan: best, doubtful };
  const certain = planWith((id) => !uncertain.has(id));
  return { plan: certain, doubtful: certain.action === "CONSIDER_BUY" ? [] : doubtful };
}

export type DecisionStage = "eligibility" | "scoring" | "allocation";

/**
 * Turns everything that is known into one of six actions. `docs/recommendations.md`
 * explains the order in which they are considered. The same input always gives
 * the same decision, which is how an old one can be checked.
 *
 * Names each stage before it starts, so the caller can tell how far it is.
 */
export function* decideInStages(input: DecisionInput, policy: RecommendationPolicy): Generator<DecisionStage, Decision, void> {
  const { context, candidates, metrics } = input;
  const { today, neededBy, portfolio: { positions }, limits, maxInstrumentRiskLevel } = context;
  yield "eligibility";
  const screening = evaluateEligibility(context, candidates, policy.eligibility);
  const { cash, portfolioValueMinor } = screening;
  const targetAllocation = targetWhileSaving(cash, input.targetAllocation);
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const isWanted = (assetClass: InstrumentClass) => parseDecimal(targetAllocation[assetClass] ?? "0", TARGET_FRACTION_DIGITS) > 0n;
  const isWantedCandidate = (id: string) => isWanted(byId.get(id)!.assetClass);

  yield "scoring";
  const scores = scoreCandidates(
    screening.candidates.filter(({ eligible }) => eligible).map((assessment) => ({ candidate: byId.get(assessment.id)!, assessment, metrics: metrics.get(assessment.id) ?? new Map() })),
    { today, neededBy, targetAllocation, portfolioValueMinor, investableCashMinor: cash.investableCashMinor, positions, maxInstrumentRiskLevel },
    policy,
  );
  yield "allocation";
  const { plan, doubtful } = planPurchases(input, screening, scores, targetAllocation);
  const reviews = reviewHoldings(positions, { portfolioValueMinor, limits, maxInstrumentRiskLevel });
  const unjudged = screening.candidates
    .filter(({ id, reasons }) => reasons.length > 0 && isWantedCandidate(id) && reasons.every(({ code }) => DATA_GAPS.has(code)))
    .map(({ id }) => id).sort(compareText);

  const isHeldBack = screening.candidates.some(({ id, reasons }) => isWantedCandidate(id) && reasons.some(({ code }) => BEHAVIOR_HOLDS.has(code))
    && isWithinReach(reasons.filter(({ code }) => !BEHAVIOR_HOLDS.has(code))));

  const asked = (Object.keys(targetAllocation) as InstrumentClass[]).filter((assetClass) => assetClass !== "cash" && isWanted(assetClass) && (input.assetClasses?.includes(assetClass) ?? true));
  const { saving } = plan;
  const isTooFar = saving !== null && saving.purpose === "purchase" && saving.constraint !== "target_reached";
  // Without anything that could be judged, "do not buy" would be a guess.
  const isUnknown = saving === null && asked.length > 0 && !scores.some(({ id }) => isWantedCandidate(id))
    && (unjudged.length > 0 || !candidates.some(({ assetClass }) => asked.includes(assetClass)));

  function chooseAction(): RecommendationAction {
    if (plan.action === "CONSIDER_BUY") return "CONSIDER_BUY";
    if (doubtful.length > 0) return "WATCH";
    if (plan.action === "ACCUMULATE_CASH") return "ACCUMULATE_CASH";
    if (isHeldBack) return "REVIEW";
    if (isUnknown) return "INSUFFICIENT_DATA";
    if (reviews.length > 0) return "REVIEW";
    return isTooFar ? "WATCH" : "HOLD";
  }
  const action = chooseAction();
  const watched: Decision["watched"] = action !== "WATCH" ? []
    : doubtful.length > 0 ? doubtful.map((candidateId) => ({ candidateId, reason: "score_incomplete" }))
      : [{ candidateId: saving!.candidateId!, reason: "saving_takes_too_long" }];

  const chosen = new Set([...plan.purchases, ...watched].map(({ candidateId }) => candidateId));
  const boughtKinds = new Set(plan.purchases.map(({ kind }) => kind));
  const alternatives = scores
    .filter(({ id }) => !chosen.has(id) && isWantedCandidate(id))
    .sort((left, right) => left.rank - right.rank || Number(boughtKinds.has(right.kind)) - Number(boughtKinds.has(left.kind)) || compareText(left.kind, right.kind) || compareText(left.id, right.id))
    .slice(0, MAX_ALTERNATIVES)
    .map(({ id }) => id);

  function assessConfidence(): Decision["confidence"] {
    let level = LEVELS.length - 1;
    const reasons: ConfidenceReason[] = [];
    const lower = (reason: ConfidenceReason, to: ConfidenceLevel) => {
      reasons.push(reason);
      level = Math.min(level, LEVELS.indexOf(to));
    };
    const least = Math.min(level, ...scores.filter(({ id }) => chosen.has(id)).map(({ confidence }) => LEVELS.indexOf(confidence)));
    if (least < level) lower("score_incomplete", LEVELS[least]!);
    if ([...chosen].some((id) => byId.get(id)!.price?.isFlagged === true)) lower("price_flagged", "medium");
    // What is not known cannot make a purchase wrong, but it can make waiting wrong.
    if (action === "INSUFFICIENT_DATA") lower("candidates_unjudged", "low");
    else if (plan.purchases.length === 0 && plan.action !== "HOLD" && unjudged.length > 0 && saving?.purpose !== "emergency_fund") lower("candidates_unjudged", "medium");
    if (positions.some(({ isPriceCurrent, isRepaid }) => !isPriceCurrent && !isRepaid)) lower("holdings_without_price", "medium");
    if (input.isCashIncomplete) lower("cash_incomplete", "medium");
    if (addMonths(input.baselineSince, BASELINE_VALID_MONTHS) < today) lower("baseline_old", "medium");
    return { level: LEVELS[level]!, reasons: reasons.length === 0 ? ["complete"] : reasons };
  }

  // Without a purchase, everything that was weighed counts, and so does the price of what is saved for.
  const usedIds = plan.purchases.length > 0 ? plan.purchases.map(({ candidateId }) => candidateId)
    : [...new Set([...scores.map(({ id }) => id), ...(saving?.candidateId == null ? [] : [saving.candidateId])])];
  const usedPrices = usedIds.flatMap((id) => {
    const { assetClass, price } = byId.get(id)!;
    return price === null ? [] : [{ assetClass, asOf: price.asOf }];
  });
  const freshUntil = rangeOf(usedPrices.map(({ assetClass, asOf }) => {
    const days = assetClass === "cash" ? 0 : policy.eligibility.priceMaxAgeDays[assetClass];
    return new Date(asOf.getTime() + (days + 1) * DAY_MS);
  }))?.oldest ?? null;

  const reviewMonths = Math.min(REVIEW_AFTER_MONTHS[action], action === "ACCUMULATE_CASH" ? Math.max(1, saving?.months ?? Infinity) : Infinity);
  return {
    action,
    holdReason: action !== "HOLD" ? null : saving !== null ? "target_reached" : asked.length === 0 || plan.constraints.includes("no_target") ? "no_target" : "nothing_suits",
    screening,
    scores,
    plan,
    targetAllocation,
    watched,
    reviews,
    isHeldBack,
    unjudged,
    alternatives,
    confidence: assessConfidence(),
    reviewOn: addMonths(today, reviewMonths),
    freshUntil,
    pricesFrom: rangeOf([...usedPrices.map(({ asOf }) => asOf), ...positions.flatMap(({ pricedAt }) => pricedAt === null ? [] : [pricedAt])]),
    formulaVersion: DECISION_FORMULA_VERSION,
  };
}

/** All stages at once. */
export function decide(input: DecisionInput, policy: RecommendationPolicy): Decision {
  const stages = decideInStages(input, policy);
  let step = stages.next();
  while (!step.done) step = stages.next();
  return step.value;
}
