import { roundDivide } from "../internal/assertions.js";
import type { GoalMoney } from "../goals/funding.js";
import { MAX_PROJECTION_MONTHS, requiredMonthlyContribution } from "../goals/plan.js";
import type { HoldingOutcome } from "./holdings.js";

/** In the order in which they get their money. */
export type ScenarioGoal = Readonly<GoalMoney & {
  id: string;
  targetMinor: bigint;
  /** Full months left; 0 means that one contribution can still be made now. */
  months: number;
  /** Its date has passed, so there is nothing to plan for. */
  isOverdue: boolean;
}>;

export type GoalOutcome = {
  id: string;
  fundedMinor: bigint;
  /** Null while the goal is overdue. */
  requiredMonthlyMinor: bigint | null;
  /** At the target date; null while the goal is overdue or nobody knows what is invested each month. */
  projectedMinor: bigint | null;
};

/** Money of the goal is counted at what it cost, so it falls by the same percentage as the value. */
export function changeFunding({ cashMinor, holdings }: GoalMoney, outcomes: ReadonlyMap<string, HoldingOutcome>): bigint {
  return holdings.reduce((sum, { instrumentId, costBasisMinor }) => {
    const outcome = outcomes.get(instrumentId);
    return sum + (outcome === undefined || outcome.beforeMinor === 0n ? costBasisMinor : roundDivide(costBasisMinor * outcome.afterMinor, outcome.beforeMinor));
  }, cashMinor);
}

/**
 * Each month the first goal gets what it still needs to be ready in time, then
 * the next one. Money that no goal needs is left out, and nothing earns a return.
 */
export function projectGoals(goals: readonly ScenarioGoal[], fundedOf: (goal: ScenarioGoal) => bigint, contributionIn: ((month: number) => bigint) | null): GoalOutcome[] {
  const open = goals.map((goal) => ({ goal, payments: Math.min(Math.max(goal.months, 1), MAX_PROJECTION_MONTHS), startMinor: fundedOf(goal), fundedMinor: fundedOf(goal) }));
  const lastMonth = contributionIn === null ? 0 : Math.max(0, ...open.map(({ goal, payments }) => goal.isOverdue ? 0 : payments));
  for (let month = 1; month <= lastMonth; month += 1) {
    let restMinor = contributionIn!(month);
    for (const item of open) {
      if (restMinor === 0n) break;
      const missingMinor = item.goal.targetMinor - item.fundedMinor;
      const paymentsLeft = BigInt(item.payments - month + 1);
      if (item.goal.isOverdue || missingMinor <= 0n || paymentsLeft <= 0n) continue;
      const neededMinor = (missingMinor + paymentsLeft - 1n) / paymentsLeft;
      const paidMinor = neededMinor < restMinor ? neededMinor : restMinor;
      item.fundedMinor += paidMinor;
      restMinor -= paidMinor;
    }
  }
  return open.map(({ goal, startMinor, fundedMinor }) => ({
    id: goal.id,
    fundedMinor: startMinor,
    requiredMonthlyMinor: goal.isOverdue ? null : requiredMonthlyContribution({ fundedMinor: startMinor, targetMinor: goal.targetMinor, months: goal.months }),
    projectedMinor: goal.isOverdue || contributionIn === null ? null : fundedMinor,
  }));
}
