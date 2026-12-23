import type { InstrumentClass } from "../instruments/index.js";
import { parseDecimal } from "../decimal/index.js";
import { assertScenario, NO_CHANGE, SCENARIO_ASSUMPTIONS, type ScenarioParameters } from "./assumptions.js";
import { describeCashFlow, type CashFlow, type ScenarioProfile } from "./cash-flow.js";
import { changeFunding, projectGoals, type GoalOutcome, type ScenarioGoal } from "./goals.js";
import { changeHolding, type HoldingOutcome, type ScenarioHolding } from "./holdings.js";

export type ScenarioInput = Readonly<{
  today: string;
  /** Cash of the ledger; below zero when deposits are missing from it. */
  cashMinor: bigint;
  holdings: readonly ScenarioHolding[];
  /** Only those that money is set aside for. */
  goals: readonly ScenarioGoal[];
  /** Null while the user did not fill it in. */
  profile: ScenarioProfile | null;
  /** Percent of the portfolio, by class. A class without one is not limited. */
  maxAssetClassExposure: Readonly<Partial<Record<InstrumentClass, string>>>;
}>;

export type ClassExposure = {
  assetClass: InstrumentClass;
  valueMinor: bigint;
  isAboveLimit: boolean;
};

export type ScenarioSide = {
  portfolioMinor: bigint;
  exposures: ClassExposure[];
  goals: GoalOutcome[];
  cashFlow: CashFlow | null;
};

export type ScenarioResult = {
  before: ScenarioSide;
  after: ScenarioSide;
  holdings: HoldingOutcome[];
  /** Value of the holdings whose change could not be calculated completely. */
  uncertainMinor: bigint;
  assumptionsVersion: string;
};

const sumOf = (values: readonly bigint[]) => values.reduce((sum, value) => sum + value, 0n);
const LIMIT_FRACTION_DIGITS = 2;
const WHOLE_LIMIT = 10_000n;

function listExposures({ cashMinor, holdings, maxAssetClassExposure }: ScenarioInput, valueOf: (holding: ScenarioHolding) => bigint): ClassExposure[] {
  const values = new Map<InstrumentClass, bigint>();
  for (const holding of holdings) values.set(holding.assetClass, (values.get(holding.assetClass) ?? 0n) + valueOf(holding));
  if (cashMinor > 0n) values.set("cash", (values.get("cash") ?? 0n) + cashMinor);
  const wholeMinor = sumOf([...values.values()]);
  return [...values].map(([assetClass, valueMinor]) => {
    const limit = parseDecimal(maxAssetClassExposure[assetClass] ?? "100", LIMIT_FRACTION_DIGITS);
    return { assetClass, valueMinor, isAboveLimit: valueMinor * WHOLE_LIMIT > limit * wholeMinor };
  });
}

/** Calculates the situation as it is and as it would be. Without any change both are the same. */
export function runScenario(input: ScenarioInput, parameters: ScenarioParameters): ScenarioResult {
  assertScenario(parameters);
  const sideOf = (change: ScenarioParameters) => {
    const holdings = input.holdings.map((holding) => changeHolding(holding, input.today, change));
    const outcomes = new Map(holdings.map((outcome) => [outcome.instrumentId, outcome]));
    const flow = input.profile === null ? null : describeCashFlow(input.profile, change);
    const isShort = change.incomeDropBps > 0;
    const side: ScenarioSide = {
      portfolioMinor: input.cashMinor + sumOf(holdings.map(({ afterMinor }) => afterMinor)),
      exposures: listExposures(input, ({ instrumentId }) => outcomes.get(instrumentId)!.afterMinor),
      goals: projectGoals(
        input.goals,
        (goal) => changeFunding(goal, outcomes),
        flow && ((month) => isShort && month <= change.incomeDropMonths ? flow.monthlyContributionMinor : flow.laterContributionMinor),
      ),
      cashFlow: flow,
    };
    return { side, holdings };
  };
  const { side: before } = sideOf(NO_CHANGE);
  const { side: after, holdings } = sideOf(parameters);
  return {
    before,
    after,
    holdings,
    uncertainMinor: sumOf(holdings.flatMap(({ rateEffect, beforeMinor }) => rateEffect?.status === "unavailable" ? [beforeMinor] : [])),
    assumptionsVersion: SCENARIO_ASSUMPTIONS.version,
  };
}
