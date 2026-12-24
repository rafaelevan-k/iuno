import { formatDecimal, parseDecimal } from "../decimal/index.js";
import type { Candidate, CandidateKind, EligibilityCode, EligibilityResult } from "../eligibility/index.js";
import { assertNonNegative, roundDivide } from "../internal/assertions.js";
import { QUANTITY_FRACTION_DIGITS } from "../portfolio/index.js";
import type { CandidateScore } from "../scoring/index.js";
import { createOrderSizes, type Order, type OrderSizes } from "./orders.js";
import { ALLOCATION_FORMULA_VERSION, AMOUNT_STEP_MINOR, MAX_MONTHS_OF_SAVING, MAX_OPTIONS_PER_KIND, MAX_PURCHASES, PLAN_WEIGHTS, WORST_FEE_PERCENT, type PlanConstraint } from "./rules.js";
import { describeSituation, targetWhileSaving, type Situation, type SituationInput, type SizedOrder } from "./situation.js";

export type AllocationInput = Omit<SituationInput, "screening"> & Readonly<{
  screening: EligibilityResult;
  candidates: readonly Candidate[];
  /** Of every candidate that was let through. */
  scores: readonly CandidateScore[];
  /** What is added every month, for the estimate of how long saving takes. */
  monthlyContributionMinor: bigint;
}>;

export type PlannedPurchase = Readonly<{
  candidateId: string;
  kind: CandidateKind;
  /** An estimate for a fund, because its price is known after the order. */
  quantity: string;
  grossMinor: bigint;
  priceBufferMinor: bigint;
  feeMinor: bigint;
  totalMinor: bigint;
  /** What keeps this purchase from being larger. */
  limitedBy: PlanConstraint;
}>;

export type SavingGoal = Readonly<{
  purpose: "emergency_fund" | "purchase";
  /** What the money is for; null for the emergency fund. */
  candidateId: string | null;
  /** What has to be there. */
  minimumMinor: bigint;
  /** What is still missing. */
  gapMinor: bigint;
  /** Null when nothing is added every month. */
  months: number | null;
  /** What stands in the way until then; null for the emergency fund. */
  constraint: PlanConstraint | null;
}>;

/** 0 to 100, with four decimals. */
export type PlanPoints = Readonly<{ total: string; closeness: string; score: string; cost: string }>;

export type AllocationPlan = Readonly<{
  action: "CONSIDER_BUY" | "ACCUMULATE_CASH" | "HOLD";
  investableCashMinor: bigint;
  purchases: readonly PlannedPurchase[];
  /** What is left after the purchases, their fees, and the price buffers. */
  remainingCashMinor: bigint;
  constraints: readonly PlanConstraint[];
  points: PlanPoints | null;
  /** Only without purchases, and null when no amount of money would help. */
  saving: SavingGoal | null;
  formulaVersion: string;
}>;

type Option = Readonly<{ candidate: Candidate; kind: CandidateKind; sizes: OrderSizes; relativeScore: bigint }>;
type Choice = Readonly<{ option: Option; units: bigint; order: Order; candidate: Candidate }>;

const POINTS_FRACTION_DIGITS = 4;
const FULL_POINTS = 100n * 10n ** BigInt(POINTS_FRACTION_DIGITS);
/** The first steps of the search are a fiftieth of the money, and every next round is ten times finer. */
const FIRST_STEPS = 50n;
/** Reasons that more money can take away. */
const CURED_BY_MONEY: ReadonlySet<EligibilityCode> = new Set<EligibilityCode>(["no_investable_cash", "below_minimum_purchase", "asset_class_exposure", "issuer_exposure"]);
/** Whether somebody with enough money could buy it. Holds as well for one that was not ruled out. */
export const isWithinReach = (reasons: readonly Readonly<{ code: EligibilityCode }>[]) => reasons.every(({ code }) => CURED_BY_MONEY.has(code));
const LARGEST_SAVING_MINOR = 10n ** 18n;

const compareText = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;
const compareSize = (left: bigint, right: bigint) => left < right ? -1 : left > right ? 1 : 0;
const choose = (option: Option, units: bigint): Choice => ({ option, units, order: option.sizes.size(units), candidate: option.candidate });

const totalOf = (choices: readonly Choice[]) => choices.reduce((sum, { order }) => sum + order.totalMinor, 0n);

function listOptions({ candidates, scores, screening }: AllocationInput, situation: Situation): Option[] {
  const scored = new Set(scores.map(({ id }) => id));
  const unscored = screening.candidates.find(({ id, eligible }) => eligible !== scored.has(id));
  if (unscored !== undefined) throw new RangeError(`only a candidate that was let through has a score, unlike ${unscored.id}`);
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const points = scores.map(({ id, kind, total }) => ({ id, kind, total: parseDecimal(total, POINTS_FRACTION_DIGITS) }));
  const best = new Map<CandidateKind, bigint>();
  for (const { kind, total } of points) if (total > (best.get(kind) ?? 0n)) best.set(kind, total);

  const counts = new Map<CandidateKind, number>();
  return points
    .sort((left, right) => compareText(left.kind, right.kind) || compareSize(right.total, left.total) || compareText(left.id, right.id))
    .flatMap(({ id, kind, total }) => {
      const candidate = byId.get(id);
      const sizes = candidate === undefined ? null : createOrderSizes(candidate);
      if (candidate === undefined || sizes === null) throw new RangeError(`candidate ${id} has a score but cannot be bought`);
      const highest = best.get(kind) ?? 0n;
      // Points of another kind mean something else, so they only count next to the best of the same kind.
      const option = { candidate, kind, sizes, relativeScore: highest === 0n ? FULL_POINTS : roundDivide(total * FULL_POINTS, highest) };
      const count = counts.get(kind) ?? 0;
      // What does not help by itself does not help beside another purchase either.
      const smallest = [choose(option, sizes.smallest)];
      if (count === MAX_OPTIONS_PER_KIND || !situation.isWanted(candidate.assetClass) || situation.findBrokenLimit(smallest) !== null || situation.measureProgress(smallest) <= 0n) return [];
      counts.set(kind, count + 1);
      return [option];
    });
}

function listCombinations<Item>(items: readonly Item[], largest: number): Item[][] {
  const combinations: Item[][] = [];
  const extend = (chosen: Item[], from: number) => {
    if (chosen.length > 0) combinations.push(chosen);
    if (chosen.length === largest) return;
    for (let index = from; index < items.length; index += 1) extend([...chosen, items[index]!], index + 1);
  };
  extend([], 0);
  return combinations;
}

/**
 * Starts with the smallest purchase of each and hands out the rest bit by bit,
 * every time to the one that brings the portfolio nearest to its target.
 */
function divideMoney(options: readonly Option[], situation: Situation): Choice[] | null {
  let choices = options.map((option) => choose(option, option.sizes.smallest));
  if (situation.findBrokenLimit(choices) !== null) return null;

  for (let step = situation.cashMinor / FIRST_STEPS; ; step /= 10n) {
    const isLast = step <= AMOUNT_STEP_MINOR;
    // Large steps leave enough for the finer ones to even out the differences between the classes.
    const reservedMinor = isLast ? 0n : step * BigInt(options.length);
    for (;;) {
      let best: { choices: Choice[]; gained: bigint; spent: bigint } | null = null;
      for (const [index, choice] of choices.entries()) {
        const { sizes } = choice.option;
        const extra = isLast || step < sizes.unitMinor ? 1n : step / sizes.unitMinor;
        const larger = choose(choice.option, choice.units + extra);
        const next = choices.with(index, larger);
        if (situation.findBrokenLimit(next) !== null || totalOf(next) + reservedMinor > situation.cashMinor) continue;
        // Judged by the last bit of the step, so a large step never goes too far.
        const almost = choose(choice.option, larger.units - 1n);
        const gained = situation.measureProgress(next) - situation.measureProgress(choices.with(index, almost));
        const spent = larger.order.grossMinor - almost.order.grossMinor;
        if (gained <= 0n) continue;
        // The options are sorted, so the better one of a kind wins when both help as much.
        if (best === null || gained * best.spent > best.gained * spent) best = { choices: next, gained, spent };
      }
      if (best === null) break;
      choices = best.choices;
    }
    if (isLast) return choices;
  }
}

type Plan = Readonly<{ choices: readonly Choice[]; progress: bigint }>;

function gradePlan({ choices, progress }: Plan, bestProgress: bigint) {
  let investedMinor = 0n;
  let feesMinor = 0n;
  let weighted = 0n;
  for (const { order, option } of choices) {
    investedMinor += order.grossMinor;
    feesMinor += order.feeMinor;
    weighted += order.grossMinor * option.relativeScore;
  }
  const closeness = roundDivide(progress * FULL_POINTS, bestProgress);
  const score = roundDivide(weighted, investedMinor);
  const lost = roundDivide(feesMinor * 100n * FULL_POINTS, investedMinor * BigInt(WORST_FEE_PERCENT));
  const cost = lost > FULL_POINTS ? 0n : FULL_POINTS - lost;
  return { closeness, score, cost, total: BigInt(PLAN_WEIGHTS.closeness) * closeness + BigInt(PLAN_WEIGHTS.score) * score + BigInt(PLAN_WEIGHTS.cost) * cost };
}

const idsOf = ({ choices }: Plan) => choices.map(({ candidate }) => candidate.id).sort(compareText).join(" ");

function findBestPlan(options: readonly Option[], situation: Situation) {
  const plans = listCombinations(options, MAX_PURCHASES).flatMap((combination): Plan[] => {
    const choices = divideMoney(combination, situation);
    if (choices === null) return [];
    const progress = situation.measureProgress(choices);
    // Buying is never the goal: a plan that leads away from the target is no plan.
    return progress > 0n ? [{ choices, progress }] : [];
  });
  const bestProgress = plans.reduce((best, { progress }) => progress > best ? progress : best, 0n);
  return plans
    .map((plan) => ({ plan, points: gradePlan(plan, bestProgress) }))
    .sort((left, right) => compareSize(right.points.total, left.points.total) || compareSize(right.points.closeness, left.points.closeness) || left.plan.choices.length - right.plan.choices.length || compareText(idsOf(left.plan), idsOf(right.plan)))[0];
}

/** Why the next lot or round amount of this purchase is not part of the plan. */
function findLimit(choices: readonly Choice[], index: number, situation: Situation): PlanConstraint {
  const { option, units } = choices[index]!;
  const broken = situation.findBrokenLimit(choices.with(index, choose(option, units + 1n)));
  if (broken === "cash") return option.sizes.isByAmount ? "cash" : "lot_size";
  return broken ?? "target_reached";
}

/** Whether one more purchase would still help, if there could be more of them. */
function isLimitedByCount(choices: readonly Choice[], options: readonly Option[], situation: Situation): boolean {
  if (choices.length < MAX_PURCHASES) return false;
  const progress = situation.measureProgress(choices);
  return options.some((option) => {
    if (choices.some(({ candidate }) => candidate.id === option.candidate.id)) return false;
    const more: SizedOrder[] = [...choices, choose(option, option.sizes.smallest)];
    return situation.findBrokenLimit(more) === null && situation.measureProgress(more) > progress;
  });
}

const monthsToSave = (gapMinor: bigint, monthlyMinor: bigint) => monthlyMinor === 0n ? null : Number((gapMinor + monthlyMinor - 1n) / monthlyMinor);

/** The least money with which the smallest purchase of one candidate makes sense. */
function findSaving(input: AllocationInput): SavingGoal | null {
  const { screening: { cash, candidates: assessments }, monthlyContributionMinor } = input;
  const curable = new Set(assessments.filter(({ reasons }) => isWithinReach(reasons)).map(({ id }) => id));
  let best: { candidateId: string; extraMinor: bigint; constraint: PlanConstraint } | null = null;

  for (const candidate of [...input.candidates].sort((left, right) => compareText(left.id, right.id))) {
    if (!describeSituation(input).isWanted(candidate.assetClass)) continue;
    const sizes = curable.has(candidate.id) ? createOrderSizes(candidate) : null;
    if (sizes === null) continue;
    const orders = [{ candidate, order: sizes.size(sizes.smallest) }];
    // Every one of these gets easier with more money, so there is one amount from which all of them are met.
    const findObstacle = (extraMinor: bigint): PlanConstraint | null => {
      const situation = describeSituation(input, extraMinor);
      const broken = situation.findBrokenLimit(orders);
      if (broken !== null) return broken === "cash" ? "minimum_purchase" : broken;
      return situation.measureProgress(orders) > 0n ? null : "target_reached";
    };
    let enough: bigint = best?.extraMinor ?? LARGEST_SAVING_MINOR;
    if (findObstacle(enough) !== null) continue;
    let tooLittle = -1n;
    while (enough - tooLittle > 1n) {
      const middle = (enough + tooLittle) / 2n;
      if (findObstacle(middle) === null) enough = middle;
      else tooLittle = middle;
    }
    if (best === null || enough < best.extraMinor) best = { candidateId: candidate.id, extraMinor: enough, constraint: findObstacle(enough - 1n) ?? "minimum_purchase" };
  }
  if (best === null) return null;
  const gapMinor = best.extraMinor + cash.missingCashMinor;
  return { purpose: "purchase", candidateId: best.candidateId, minimumMinor: cash.investableCashMinor + best.extraMinor, gapMinor, months: monthsToSave(gapMinor, monthlyContributionMinor), constraint: best.constraint };
}

function planWithoutPurchases(input: AllocationInput): AllocationPlan {
  const { screening: { cash }, monthlyContributionMinor } = input;
  const toEmergencyFund = (gapMinor: bigint): SavingGoal => {
    return { purpose: "emergency_fund", candidateId: null, minimumMinor: cash.emergencyFundCurrentMinor + gapMinor, gapMinor, months: monthsToSave(gapMinor, monthlyContributionMinor), constraint: null };
  };
  const saving = cash.reasons.includes("emergency_fund_below_floor")
    ? toEmergencyFund(cash.emergencyFundFloorMinor - cash.emergencyFundCurrentMinor)
    : findSaving(input) ?? (cash.emergencyFundGapMinor > 0n ? toEmergencyFund(cash.emergencyFundGapMinor) : null);

  // Someone who has what they want, or cannot get there in time, has nothing to save for.
  const isWorthSaving = saving !== null && saving.constraint !== "target_reached" && (saving.purpose === "emergency_fund" || saving.months === null || saving.months <= MAX_MONTHS_OF_SAVING);
  return {
    action: isWorthSaving ? "ACCUMULATE_CASH" : "HOLD",
    investableCashMinor: cash.investableCashMinor,
    purchases: [],
    remainingCashMinor: cash.investableCashMinor,
    constraints: saving === null ? (input.screening.candidates.some(({ eligible }) => eligible) ? ["no_target"] : []) : saving.constraint === null ? [] : [saving.constraint],
    points: null,
    saving,
    formulaVersion: ALLOCATION_FORMULA_VERSION,
  };
}

/**
 * Divides the money over purchases that can really be made. Every combination
 * of at most three options is tried, and the one with the most points wins:
 * mostly for coming near the target, then for the scores of what is bought,
 * then for low fees. `docs/allocation.md` explains it. The same input always
 * gives the same plan.
 */
export function planAllocation(given: AllocationInput): AllocationPlan {
  assertNonNegative(given.monthlyContributionMinor, "monthlyContributionMinor");
  const { cash } = given.screening;
  const input: AllocationInput = { ...given, targetAllocation: targetWhileSaving(cash, given.targetAllocation) };
  if (cash.investableCashMinor === 0n) return planWithoutPurchases(input);

  const situation = describeSituation(input);
  const options = listOptions(input, situation);
  const best = findBestPlan(options, situation);
  if (best === undefined) return planWithoutPurchases(input);

  const { plan: { choices }, points } = best;
  const purchases = choices.map(({ order: { quantityMicros, ...amounts }, option: { kind }, candidate }, index): PlannedPurchase => ({
    candidateId: candidate.id,
    kind,
    quantity: formatDecimal(quantityMicros, QUANTITY_FRACTION_DIGITS),
    ...amounts,
    limitedBy: findLimit(choices, index, situation),
  }));
  const constraints = new Set<PlanConstraint>(purchases.map(({ limitedBy }) => limitedBy));
  if (isLimitedByCount(choices, options, situation)) constraints.add("purchase_count");
  const pointsOf = (value: bigint) => formatDecimal(value, POINTS_FRACTION_DIGITS);
  return {
    action: "CONSIDER_BUY",
    investableCashMinor: cash.investableCashMinor,
    purchases,
    remainingCashMinor: purchases.reduce((rest, { totalMinor }) => rest - totalMinor, cash.investableCashMinor),
    constraints: [...constraints],
    points: { total: pointsOf(roundDivide(points.total, 100n)), closeness: pointsOf(points.closeness), score: pointsOf(points.score), cost: pointsOf(points.cost) },
    saving: null,
    formulaVersion: ALLOCATION_FORMULA_VERSION,
  };
}
