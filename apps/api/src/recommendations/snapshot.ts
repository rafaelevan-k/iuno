import type { AssetClass, RecommendationConstraints } from "@iuno/contracts";
import {
  BehaviorSignalRepository,
  FinancialProfileRepository,
  GoalRepository,
  InstrumentRepository,
  MetricRepository,
  PortfolioRepository,
  readAtOneMoment,
  RiskAssessmentRepository,
  UserSettingsRepository,
  type CatalogInstrumentRow,
  type FinancialProfileRow,
  type GoalRow,
  type IunoDatabase,
  type RecommendationRequestRow,
  type RiskAssessmentRow,
} from "@iuno/db";
import { parseDecimal } from "@iuno/domain/decimal";
import { evaluateEligibility, neededByWithoutGoal } from "@iuno/domain/eligibility";
import { addMonths } from "@iuno/domain/goals";
import type { MetricType } from "@iuno/domain/metrics";
import { combineTargets, findCashShortfall } from "@iuno/domain/portfolio";
import type { PriceMaxAge } from "@iuno/domain/prices";
import { RISK_QUESTIONNAIRE } from "@iuno/domain/profile";
import { SNAPSHOT_VERSION, toDecisionInput, type DecisionSnapshot, type SnapshotCandidate, type SnapshotHolding } from "@iuno/domain/recommendation";
import type { RecommendationPolicy, ScoringMetric } from "@iuno/domain/scoring";

import { listSignalsInForce } from "../behavior/in-force.js";
import { MetricService } from "../instruments/metrics.js";
import { factsOf } from "../instruments/service.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { moneyFromMinor, moneyToMinor } from "../portfolio/amounts.js";
import { valueLedger, type ValuedLedger } from "../portfolio/value-ledger.js";
import { readSettings } from "../profile/settings.js";

/** What a request asks for, apart from the columns that it has of its own. */
export type StoredConstraints = RecommendationConstraints & {
  assetClasses: Exclude<AssetClass, "cash">[] | null;
  /** False when the user left the horizon to Iuno. */
  isHorizonGiven: boolean;
};

const PERCENT_FRACTION_DIGITS = 2;

const canonicalMoney = (amount: string) => moneyFromMinor(moneyToMinor(amount));

function toHolding({ instrument, price, priceQuality, maturedOn, currentValue }: ValuedLedger["positions"][number]): SnapshotHolding {
  const facts = factsOf(instrument);
  return {
    instrumentId: instrument.id,
    name: instrument.name,
    assetClass: instrument.assetClass as AssetClass,
    issuer: instrument.issuerOrManager,
    category: facts.category,
    riskLevel: facts.riskLevel,
    value: moneyFromMinor(currentValue),
    isRepaid: maturedOn !== null,
    pricedAt: price === null || price.source === null ? null : price.asOf.toISOString(),
    isPriceCurrent: priceQuality === "valid" || priceQuality === "warning",
  };
}

const toCandidate = (row: CatalogInstrumentRow): Omit<SnapshotCandidate, "metrics"> => ({
  id: row.id,
  assetClass: row.assetClass as AssetClass,
  symbol: row.symbol,
  name: row.name,
  issuer: row.issuerOrManager,
  currency: row.currency,
  status: row.status,
  verifiedOn: row.metadataVerifiedOn,
  facts: factsOf(row),
  price: row.price && {
    marketSnapshotId: row.price.marketSnapshotId,
    unitPrice: row.price.unitPrice,
    asOf: row.price.asOf.toISOString(),
    receivedAt: row.price.receivedAt.toISOString(),
    source: row.price.source,
    isFlagged: row.price.qualityStatus === "warning",
  },
});

const goalTarget = ({ targetAmount, targetAllocation }: GoalRow) => ({
  targetMinor: moneyToMinor(targetAmount),
  sharesBps: new Map(Object.entries(targetAllocation as Record<AssetClass, string>).map(([assetClass, share]) => [assetClass as AssetClass, parseDecimal(share, PERCENT_FRACTION_DIGITS)])),
});

/** The largest fall in a year that the user said to accept. */
function largestLossOf(answers: unknown): number | null {
  const answer = (answers as Record<string, string>).largest_loss;
  return RISK_QUESTIONNAIRE.questions.find(({ id }) => id === "largest_loss")?.options.find(({ id }) => id === answer)?.lossPercent ?? null;
}

const earliest = (one: string, other: string) => one < other ? one : other;

/** The day on which the money is needed, and what tells so. */
export function findNeededBy(today: string, { goal, horizonMonths, answers }: { goal: GoalRow | undefined; horizonMonths: number | null; answers: unknown }): Pick<DecisionSnapshot, "neededBy" | "neededByFrom"> {
  const asked = horizonMonths === null ? null : addMonths(today, horizonMonths);
  if (goal !== undefined) {
    const neededBy = asked === null ? goal.targetDate : earliest(asked, goal.targetDate);
    return { neededBy, neededByFrom: neededBy === goal.targetDate ? "goal" : "request" };
  }
  if (asked !== null) return { neededBy: asked, neededByFrom: "request" };
  const neededBy = neededByWithoutGoal(today, answers as Record<string, string>);
  if (neededBy === null) throw new Error("The risk assessment does not tell when the money is needed");
  return { neededBy, neededByFrom: "questionnaire" };
}

export type SnapshotSources = {
  db: IunoDatabase;
  userId: string;
  policy: RecommendationPolicy;
  priceMaxAge?: PriceMaxAge | undefined;
};

type Situation = { request: RecommendationRequestRow; profile: FinancialProfileRow; assessment: RiskAssessmentRow };

/**
 * Gathers everything that the decision needs, all of it as it was at one
 * moment. The profile and the risk assessment are the ones that the request was
 * accepted with, so a change that is made meanwhile waits for the next request.
 */
export async function takeSnapshot(request: RecommendationRequestRow, { db, userId, policy, priceMaxAge }: SnapshotSources): Promise<DecisionSnapshot> {
  const constraints = request.constraints as StoredConstraints;
  const withoutMetrics = await readAtOneMoment(db, async (moment) => {
    const [profile, assessment, goals, settings, ledger, signals, candidates] = await Promise.all([
      new FinancialProfileRepository(moment, userId).find(request.financialProfileId),
      new RiskAssessmentRepository(moment, userId).find(request.riskAssessmentId),
      new GoalRepository(moment, userId).list({ status: "active" }),
      readSettings(new UserSettingsRepository(moment, userId)),
      valueLedger(new PortfolioRepository(moment, userId), { priceMaxAge }),
      listSignalsInForce({ signals: new BehaviorSignalRepository(moment, userId), settings: new UserSettingsRepository(moment, userId) }),
      new InstrumentRepository(moment, userId).listCandidates({ assetClasses: constraints.assetClasses ?? undefined, ids: constraints.instrumentIds ?? undefined }),
    ]);
    if (profile === undefined || assessment === undefined) throw new Error("The profile of the request is gone");
    const goal = request.goalId === null ? undefined : await new GoalRepository(moment, userId).get(request.goalId);
    if (request.goalId !== null && goal === undefined) throw new Error("The goal of the request is gone");
    return describe({ request, profile, assessment }, { constraints, goal, goals, settings, ledger, signals, candidates, policy });
  });

  // Working out metrics takes time, and only matters for what may be bought at all.
  const eligible = findEligible(withoutMetrics, policy);
  const metrics = new MetricService(new MetricRepository(db), () => new Date(withoutMetrics.evaluatedAt));
  const candidates: SnapshotCandidate[] = [];
  for (const candidate of withoutMetrics.candidates) candidates.push({ ...candidate, metrics: eligible.has(candidate.id) ? await measure(metrics, candidate.id) : {} });
  return { ...withoutMetrics, candidates };
}

function findEligible(snapshot: DecisionSnapshot, policy: RecommendationPolicy): ReadonlySet<string> {
  const { context, candidates } = toDecisionInput(snapshot);
  return new Set(evaluateEligibility(context, candidates, policy.eligibility).candidates.filter(({ eligible }) => eligible).map(({ id }) => id));
}

async function measure(service: MetricService, instrumentId: string): Promise<Partial<Record<MetricType, ScoringMetric>>> {
  const { metrics } = await service.get(instrumentId);
  return Object.fromEntries(metrics.map((metric) => [metric.type, metric.status === "available" ? { value: metric.value, factId: metric.factId } : { gap: metric.reason.code }]));
}

type Gathered = {
  constraints: StoredConstraints;
  goal: GoalRow | undefined;
  goals: GoalRow[];
  settings: Awaited<ReturnType<typeof readSettings>>;
  ledger: ValuedLedger;
  signals: Awaited<ReturnType<typeof listSignalsInForce>>;
  candidates: CatalogInstrumentRow[];
  policy: RecommendationPolicy;
};

function describe({ request, profile, assessment }: Situation, { constraints, goal, goals, settings, ledger, signals, candidates, policy }: Gathered): DecisionSnapshot {
  // Taken after everything was read, so nothing in here is from later.
  const evaluatedAt = new Date();
  const today = jakartaDateOf(evaluatedAt);
  // The limits of the policy stand in until the user has chosen some.
  const { maxAssetClassExposure, maxIssuerExposure } = settings.version === 0 ? policy.exposureLimits : settings;
  return {
    version: SNAPSHOT_VERSION,
    policyVersion: policy.version,
    evaluatedAt: evaluatedAt.toISOString(),
    today,
    ...findNeededBy(today, { goal, horizonMonths: constraints.isHorizonGiven ? request.horizonMonths : null, answers: assessment.answers }),
    goal: goal === undefined ? null : { id: goal.id, name: goal.name, status: goal.status, targetDate: goal.targetDate },
    request: {
      amount: canonicalMoney(request.budgetAmount),
      confirmedFreeCash: canonicalMoney(request.confirmedFreeCash),
      committedPurchases: canonicalMoney(constraints.committedPurchases),
      assetClasses: constraints.assetClasses,
      instrumentIds: constraints.instrumentIds,
    },
    finances: {
      version: profile.version,
      since: jakartaDateOf(profile.effectiveFrom),
      monthlyExpenses: canonicalMoney(profile.monthlyExpenses),
      emergencyFundCurrent: canonicalMoney(profile.emergencyFundCurrent),
      emergencyFundTarget: canonicalMoney(profile.emergencyFundTarget),
      liquidityNeed: canonicalMoney(profile.liquidityNeed),
      monthlyContribution: canonicalMoney(profile.investableBudget),
    },
    risk: {
      version: assessment.version,
      maxInstrumentRiskLevel: Math.min(assessment.maxInstrumentRiskLevel, constraints.maxRiskLevel ?? Infinity),
      knowledgeScore: assessment.knowledgeScore,
      largestLossPercent: largestLossOf(assessment.answers),
    },
    limits: {
      settingsVersion: settings.version,
      cashBuffer: settings.cashBuffer,
      maxAssetClassExposure,
      maxIssuerExposure,
      excludedInstrumentIds: [...new Set([...settings.excludedInstrumentIds, ...constraints.excludedInstrumentIds].map((id) => id.toLowerCase()))],
      excludedIssuers: settings.excludedIssuers,
    },
    portfolio: {
      // Below zero is a gap in the records, not something that is owed.
      cash: moneyFromMinor(ledger.cashMinor > 0n ? ledger.cashMinor : 0n),
      isCashIncomplete: findCashShortfall(ledger.rows.map((row) => ({ date: jakartaDateOf(row.occurredAt), cashMinor: moneyToMinor(row.cashAmount) }))) !== null,
      holdings: ledger.positions.map(toHolding),
    },
    behaviorSignals: signals.map(({ id, signalType }) => ({ id, type: signalType })),
    targetAllocation: combineTargets<AssetClass>((goal === undefined ? goals : [goal]).map(goalTarget)),
    candidates: candidates.map((row) => ({ ...toCandidate(row), metrics: {} })),
  };
}
