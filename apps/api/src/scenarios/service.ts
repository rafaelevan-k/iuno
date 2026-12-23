import type { AssetClass, ScenarioCashFlowSide, ScenarioEligibilitySide, ScenarioGoalSide, ScenarioHolding, ScenarioParameters, ScenarioRateEffect, ScenarioResult, Settings } from "@iuno/contracts";
import type { FinancialProfileRepository, FinancialProfileRow, GoalRepository, GoalRow } from "@iuno/db";
import { formatDecimal } from "@iuno/domain/decimal";
import { calculateGoalMoney, goalProgressBps, wholeMonthsUntil } from "@iuno/domain/goals";
import { formatMetricValue } from "@iuno/domain/metrics";
import type { PriceMaxAge } from "@iuno/domain/prices";
import { runScenario, type CashFlow, type GoalOutcome, type RateEffect, type ScenarioProfile } from "@iuno/domain/scenarios";

import { toGoalTransaction } from "../goals/service.js";
import { factsOf } from "../instruments/service.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { formatShare, formatUnitPrice, moneyFromMinor, moneyToMinor } from "../portfolio/amounts.js";
import { valueLedger, type LedgerReader } from "../portfolio/value-ledger.js";
import { ASSUMPTIONS, percentFromBps, toDomainParameters, toParameters } from "./options.js";

const PERCENT_FRACTION_DIGITS = 2;

type Sources = {
  ledger: LedgerReader;
  goals: Pick<GoalRepository, "list" | "listLinkedTransactions">;
  financialProfiles: Pick<FinancialProfileRepository, "getLatest">;
  settings: { get(): Promise<Settings> };
  priceMaxAge: PriceMaxAge;
};

export type ScenarioOperations = {
  /** Calculates what the change would do. Stores nothing. */
  run(parameters: ScenarioParameters): Promise<ScenarioResult>;
};

const toProfile = (row: FinancialProfileRow, cashBuffer: string): ScenarioProfile => ({
  monthlyIncomeMinor: moneyToMinor(row.monthlyIncome),
  monthlyExpensesMinor: moneyToMinor(row.monthlyExpenses),
  investableBudgetMinor: moneyToMinor(row.investableBudget),
  emergencyFundCurrentMinor: moneyToMinor(row.emergencyFundCurrent),
  emergencyFundTargetMinor: moneyToMinor(row.emergencyFundTarget),
  requiredCashBufferMinor: moneyToMinor(cashBuffer),
});

function mapRateEffect(effect: RateEffect | null): ScenarioRateEffect | null {
  if (effect === null) return null;
  switch (effect.status) {
    case "applied": return { status: "applied", changePercent: percentFromBps(effect.ratio * 10_000), durationYears: formatMetricValue(effect.durationYears) };
    case "unavailable": return { status: "unavailable", reason: effect.gap };
    default: return { status: effect.status };
  }
}

function mapGoalSide({ fundedMinor, requiredMonthlyMinor, projectedMinor }: GoalOutcome, targetMinor: bigint): ScenarioGoalSide {
  const isReached = projectedMinor !== null && projectedMinor >= targetMinor;
  return {
    fundedAmount: moneyFromMinor(fundedMinor),
    fundedPercent: formatDecimal(goalProgressBps(fundedMinor, targetMinor), PERCENT_FRACTION_DIGITS),
    requiredMonthlyContribution: requiredMonthlyMinor === null ? null : moneyFromMinor(requiredMonthlyMinor),
    projectedAmount: projectedMinor === null ? null : moneyFromMinor(projectedMinor),
    shortfallAmount: projectedMinor === null ? null : moneyFromMinor(isReached ? 0n : targetMinor - projectedMinor),
    reachesTarget: projectedMinor === null ? null : isReached,
  };
}

const mapCashFlowSide = (flow: CashFlow): ScenarioCashFlowSide => ({
  monthlyIncome: moneyFromMinor(flow.monthlyIncomeMinor),
  monthlyContribution: moneyFromMinor(flow.monthlyContributionMinor),
  monthlyShortage: moneyFromMinor(flow.monthlyShortageMinor),
  emergencyFund: moneyFromMinor(flow.emergencyFundMinor),
  emergencyFundMonths: flow.coverageTenths === null ? null : formatDecimal(flow.coverageTenths, 1),
  emptyAfterMonths: flow.emptyAfterMonths,
  unpaidAmount: moneyFromMinor(flow.unpaidMinor),
});

const mapEligibilitySide = ({ gate }: CashFlow): ScenarioEligibilitySide => ({
  allows: gate.allows,
  investableCash: moneyFromMinor(gate.investableCashMinor),
  reasons: [...gate.reasons],
});

const sizeOf = (value: bigint) => value < 0n ? -value : value;

export class ScenarioService implements ScenarioOperations {
  constructor(private readonly sources: Sources) {}

  async run(input: ScenarioParameters): Promise<ScenarioResult> {
    const { ledger, goals, financialProfiles, settings, priceMaxAge } = this.sources;
    const parameters = toDomainParameters(input);
    const [{ valuedAt, positions, cashMinor, unitActions }, goalRows, profile, { cashBuffer, maxAssetClassExposure }] = await Promise.all([
      valueLedger(ledger, { priceMaxAge }), goals.list({ status: "active" }), financialProfiles.getLatest(), settings.get(),
    ]);
    const linked = await goals.listLinkedTransactions(goalRows.map(({ id }) => id));
    const today = jakartaDateOf(valuedAt);

    const describeGoal = (row: GoalRow) => {
      const money = calculateGoalMoney(linked.filter(({ goalId }) => goalId === row.id).map(toGoalTransaction), unitActions);
      const fundedMinor = money.holdings.reduce((sum, { costBasisMinor }) => sum + costBasisMinor, money.cashMinor);
      const targetMinor = moneyToMinor(row.targetAmount);
      return { id: row.id, ...money, targetMinor, months: wholeMonthsUntil(today, row.targetDate), isOverdue: fundedMinor < targetMinor && row.targetDate < today };
    };
    const result = runScenario({
      today,
      cashMinor,
      holdings: positions.map(({ instrument, price, latestPrice, currentValue, maturedOn }) => ({
        instrumentId: instrument.id,
        assetClass: instrument.assetClass as AssetClass,
        symbol: instrument.symbol,
        name: instrument.name,
        valueMinor: currentValue,
        price: price === null ? null : { unitPrice: formatUnitPrice(latestPrice), pricedOn: jakartaDateOf(price.asOf) },
        isRepaid: maturedOn !== null,
        terms: factsOf(instrument),
      })),
      goals: goalRows.map(describeGoal),
      profile: profile === undefined ? null : toProfile(profile, cashBuffer),
      maxAssetClassExposure,
    }, parameters);
    const { before, after } = result;

    const changeMinor = after.portfolioMinor - before.portfolioMinor;
    const wholeOf = (side: typeof before) => side.exposures.reduce((sum, { valueMinor }) => sum + valueMinor, 0n);
    const [wholeBefore, wholeAfter] = [wholeOf(before), wholeOf(after)];
    const mapExposure = ({ valueMinor, isAboveLimit }: (typeof before.exposures)[number], whole: bigint) =>
      ({ value: moneyFromMinor(valueMinor), percent: formatShare(valueMinor * 100n, whole, PERCENT_FRACTION_DIGITS), isAboveLimit });

    const holdings = positions.map(({ instrument, priceQuality }, index) => {
      const { beforeMinor, afterMinor, marketDropBps, rateEffect } = result.holdings[index]!;
      return {
        change: afterMinor - beforeMinor,
        holding: {
          instrumentId: instrument.id, assetClass: instrument.assetClass as AssetClass, symbol: instrument.symbol, name: instrument.name, priceQuality,
          before: moneyFromMinor(beforeMinor), after: moneyFromMinor(afterMinor), change: moneyFromMinor(afterMinor - beforeMinor),
          marketDropPercent: percentFromBps(marketDropBps), rateEffect: mapRateEffect(rateEffect),
        } satisfies ScenarioHolding,
      };
    });
    holdings.sort((left, right) => Number(sizeOf(right.change) - sizeOf(left.change)) || left.holding.name.localeCompare(right.holding.name));

    return {
      currency: "IDR",
      calculatedAt: valuedAt.toISOString(),
      parameters: toParameters(parameters),
      assumptions: ASSUMPTIONS,
      portfolio: {
        before: moneyFromMinor(before.portfolioMinor),
        after: moneyFromMinor(after.portfolioMinor),
        change: moneyFromMinor(changeMinor),
        changePercent: before.portfolioMinor > 0n ? formatShare(changeMinor * 100n, before.portfolioMinor, PERCENT_FRACTION_DIGITS) : null,
        uncertainValue: moneyFromMinor(result.uncertainMinor),
        allocation: before.exposures.map((exposure, index) => ({
          assetClass: exposure.assetClass,
          limitPercent: exposure.assetClass === "cash" ? null : maxAssetClassExposure[exposure.assetClass] ?? null,
          before: mapExposure(exposure, wholeBefore),
          after: mapExposure(after.exposures[index]!, wholeAfter),
        })),
        holdings: holdings.map(({ holding }) => holding),
      },
      goals: goalRows.map(({ id, name, targetAmount, targetDate }, index) => {
        const targetMinor = moneyToMinor(targetAmount);
        return { id, name, targetAmount: moneyFromMinor(targetMinor), targetDate, before: mapGoalSide(before.goals[index]!, targetMinor), after: mapGoalSide(after.goals[index]!, targetMinor) };
      }),
      cashFlow: profile === undefined ? null : {
        monthlyExpenses: moneyFromMinor(moneyToMinor(profile.monthlyExpenses)),
        emergencyFundTarget: moneyFromMinor(moneyToMinor(profile.emergencyFundTarget)),
        before: mapCashFlowSide(before.cashFlow!),
        after: mapCashFlowSide(after.cashFlow!),
      },
      eligibility: profile === undefined ? null : { before: mapEligibilitySide(before.cashFlow!), after: mapEligibilitySide(after.cashFlow!) },
    };
  }
}
