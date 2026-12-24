import { AssetClassSchema, ScenarioOptionsSchema, ScenarioParametersSchema, ScenarioResultSchema, type AssetClass, type ScenarioCashFlowSide, type ScenarioEligibilitySide, type ScenarioGoalSide, type ScenarioOptions, type ScenarioRateEffect, type ScenarioResult } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { goalProgressBps, wholeMonthsUntil } from "@iuno/domain/goals";
import { runScenario, SCENARIO_ASSUMPTIONS, SCENARIO_LIMITS, SCENARIO_PRESETS, type CashFlow, type GoalOutcome, type RateEffect, type ScenarioHolding, type ScenarioParameters, type ScenarioPresetId, type ScenarioProfile } from "@iuno/domain/scenarios";
import { http, HttpResponse, type HttpHandler } from "msw";
import { todayInJakarta } from "@/lib/format";
import { fixture } from "./fixtures";
import { invalid } from "./problems";

export const rupiah = (amount: string) => parseDecimal(amount, 2);
const money = (minor: bigint) => formatDecimal(minor, 2);
const percent = (bps: number) => formatDecimal(BigInt(Math.round(bps)), 2);
const bps = (text: string) => Number(parseDecimal(text, 2));
const share = (part: bigint, whole: bigint) => whole === BigInt(0) ? "0" : formatDecimal((part * BigInt(10_000)) / whole, 2);

const NAMES: Record<ScenarioPresetId, string> = {
  rate_up: "Suku bunga naik", rate_down: "Suku bunga turun", market_correction: "Koreksi pasar", market_crash: "Pasar jatuh",
  income_loss: "Kehilangan pemasukan", contribution_halved: "Kontribusi jadi setengah", crisis: "Krisis gabungan",
};

const toParameters = (parameters: ScenarioParameters) => ({
  rateChange: percent(parameters.rateChangeBps), marketDropPercent: percent(parameters.marketDropBps), incomeDropPercent: percent(parameters.incomeDropBps),
  incomeDropMonths: parameters.incomeDropMonths, contributionChangePercent: percent(parameters.contributionChangeBps),
});
const inPercent = ({ minimum, maximum }: { minimum: number; maximum: number }) => ({ minimum: minimum / 100, maximum: maximum / 100 });

export const scenarioOptions: ScenarioOptions = fixture(ScenarioOptionsSchema, {
  assumptions: {
    version: SCENARIO_ASSUMPTIONS.version,
    marketSensitivity: Object.fromEntries(Object.entries(SCENARIO_ASSUMPTIONS.marketSensitivity).map(([name, part]) => [name, String(part)])) as Record<AssetClass, string>,
    annualReturnPercent: "0",
  },
  limits: {
    rateChange: inPercent(SCENARIO_LIMITS.rateChangeBps), marketDropPercent: inPercent(SCENARIO_LIMITS.marketDropBps), incomeDropPercent: inPercent(SCENARIO_LIMITS.incomeDropBps),
    incomeDropMonths: { ...SCENARIO_LIMITS.incomeDropMonths }, contributionChangePercent: inPercent(SCENARIO_LIMITS.contributionChangeBps),
  },
  presets: SCENARIO_PRESETS.map(({ id, parameters }) => ({ id, name: NAMES[id], description: `Tentang ${NAMES[id].toLowerCase()}.`, parameters: toParameters(parameters) })),
});

const holdingId = (number: number) => `00000000-0000-4000-8000-0000000004${String(number).padStart(2, "0")}`;
const NO_TERMS = { couponRate: null, couponsPerYear: null, faceValue: null, maturityDate: null };

/** Something the user owns, worth `value`. */
export const holding = (number: number, name: string, assetClass: Exclude<AssetClass, "cash">, value: string, changes: Partial<ScenarioHolding> = {}): ScenarioHolding =>
  ({ instrumentId: holdingId(number), assetClass, symbol: null, name, valueMinor: rupiah(value), price: { unitPrice: "1000", pricedOn: todayInJakarta() }, isRepaid: false, terms: NO_TERMS, ...changes });

/** Everything that would let the API calculate how it reacts to interest rates. */
export const bondTerms = (maturityDate: string): Partial<ScenarioHolding> => ({ terms: { couponRate: "6.5", couponsPerYear: 2, faceValue: "1000", maturityDate } });

type Goal = { id: string; name: string; target: string; targetDate: string; cash?: string; /** Number of the holding and what it cost. */ bought?: Record<number, string> };
export type Situation = { cash: string; holdings: ScenarioHolding[]; goals: Goal[]; profile: ScenarioProfile | null; maxAssetClassExposure?: Partial<Record<AssetClass, string>> };

function toRateEffect(effect: RateEffect | null): ScenarioRateEffect | null {
  if (effect === null) return null;
  if (effect.status === "applied") return { status: "applied", changePercent: percent(effect.ratio * 10_000), durationYears: effect.durationYears.toFixed(2) };
  return effect.status === "unavailable" ? { status: "unavailable", reason: effect.gap } : { status: effect.status };
}

function toGoalSide({ fundedMinor, requiredMonthlyMinor, projectedMinor }: GoalOutcome, target: bigint): ScenarioGoalSide {
  const isReached = projectedMinor !== null && projectedMinor >= target;
  return {
    fundedAmount: money(fundedMinor), fundedPercent: formatDecimal(goalProgressBps(fundedMinor, target), 2),
    requiredMonthlyContribution: requiredMonthlyMinor === null ? null : money(requiredMonthlyMinor),
    projectedAmount: projectedMinor === null ? null : money(projectedMinor),
    shortfallAmount: projectedMinor === null ? null : money(isReached ? BigInt(0) : target - projectedMinor),
    reachesTarget: projectedMinor === null ? null : isReached,
  };
}

const toCashFlowSide = (flow: CashFlow): ScenarioCashFlowSide => ({
  monthlyIncome: money(flow.monthlyIncomeMinor), monthlyContribution: money(flow.monthlyContributionMinor), monthlyShortage: money(flow.monthlyShortageMinor),
  emergencyFund: money(flow.emergencyFundMinor), emergencyFundMonths: flow.coverageTenths === null ? null : formatDecimal(flow.coverageTenths, 1),
  emptyAfterMonths: flow.emptyAfterMonths, unpaidAmount: money(flow.unpaidMinor),
});
const toEligibilitySide = ({ gate }: CashFlow): ScenarioEligibilitySide => ({ allows: gate.allows, investableCash: money(gate.investableCashMinor), reasons: [...gate.reasons] });

/** As the API answers, with the same calculation. */
export function simulate({ cash, holdings, goals, profile, maxAssetClassExposure = {} }: Situation, parameters: ReturnType<typeof ScenarioParametersSchema.parse>): ScenarioResult {
  const today = todayInJakarta();
  const change = { rateChangeBps: bps(parameters.rateChange), marketDropBps: bps(parameters.marketDropPercent), incomeDropBps: bps(parameters.incomeDropPercent), incomeDropMonths: parameters.incomeDropMonths, contributionChangeBps: bps(parameters.contributionChangePercent) };
  const { before, after, holdings: outcomes, uncertainMinor } = runScenario({
    today, cashMinor: rupiah(cash), holdings, profile, maxAssetClassExposure,
    goals: goals.map(({ id, target, targetDate, cash: saved = "0", bought = {} }) => ({
      id, cashMinor: rupiah(saved), targetMinor: rupiah(target), months: wholeMonthsUntil(today, targetDate), isOverdue: targetDate < today,
      holdings: Object.entries(bought).map(([number, cost]) => ({ instrumentId: holdingId(Number(number)), costBasisMinor: rupiah(cost) })),
    })),
  }, change);
  const whole = (side: typeof before) => side.exposures.reduce((sum, { valueMinor }) => sum + valueMinor, BigInt(0));
  const toExposure = (side: typeof before, index: number) => ({ value: money(side.exposures[index]!.valueMinor), percent: share(side.exposures[index]!.valueMinor, whole(side)), isAboveLimit: side.exposures[index]!.isAboveLimit });
  return fixture(ScenarioResultSchema, {
    currency: "IDR", calculatedAt: "2026-12-22T03:00:00.000Z", parameters: toParameters(change), assumptions: scenarioOptions.assumptions,
    portfolio: {
      before: money(before.portfolioMinor), after: money(after.portfolioMinor), change: money(after.portfolioMinor - before.portfolioMinor),
      changePercent: before.portfolioMinor > BigInt(0) ? share(after.portfolioMinor - before.portfolioMinor, before.portfolioMinor) : null,
      uncertainValue: money(uncertainMinor),
      allocation: before.exposures.map(({ assetClass }, index) => ({ assetClass: AssetClassSchema.parse(assetClass), limitPercent: maxAssetClassExposure[assetClass] ?? null, before: toExposure(before, index), after: toExposure(after, index) })),
      holdings: holdings.map(({ instrumentId, assetClass, symbol, name }, index) => {
        const { beforeMinor, afterMinor, marketDropBps, rateEffect } = outcomes[index]!;
        return { instrumentId, assetClass: AssetClassSchema.parse(assetClass), symbol, name, priceQuality: "valid", before: money(beforeMinor), after: money(afterMinor), change: money(afterMinor - beforeMinor), marketDropPercent: percent(marketDropBps), rateEffect: toRateEffect(rateEffect) };
      }),
    },
    goals: goals.map(({ id, name, target, targetDate }, index) => ({ id, name, targetAmount: money(rupiah(target)), targetDate, before: toGoalSide(before.goals[index]!, rupiah(target)), after: toGoalSide(after.goals[index]!, rupiah(target)) })),
    cashFlow: profile && { monthlyExpenses: money(profile.monthlyExpensesMinor), emergencyFundTarget: money(profile.emergencyFundTargetMinor), before: toCashFlowSide(before.cashFlow!), after: toCashFlowSide(after.cashFlow!) },
    eligibility: profile && { before: toEligibilitySide(before.cashFlow!), after: toEligibilitySide(after.cashFlow!) },
  });
}

export function scenarioHandlers(situation: Situation) {
  const state = { situation };
  const handlers: HttpHandler[] = [
    http.get("*/v1/scenarios", () => HttpResponse.json(scenarioOptions)),
    http.post("*/v1/scenarios", async ({ request }) => {
      const parameters = ScenarioParametersSchema.safeParse(await request.json());
      if (!parameters.success) return invalid(request, [{ path: ["body"], code: "custom", message: "Parameter tidak valid." }]);
      return HttpResponse.json(simulate(state.situation, parameters.data));
    }),
  ];
  return { state, handlers };
}
