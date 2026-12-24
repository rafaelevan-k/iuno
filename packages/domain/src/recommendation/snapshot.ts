import type { TargetAllocation } from "../allocation/index.js";
import type { BehaviorSignalType } from "../behavior/index.js";
import { parseDecimal } from "../decimal/index.js";
import type { InstrumentClass } from "../instruments/index.js";
import type { MetricType } from "../metrics/index.js";
import { MONEY_FRACTION_DIGITS } from "../portfolio/index.js";
import type { ScoringMetric } from "../scoring/index.js";
import type { DecisionCandidate, DecisionInput } from "./decide.js";
import type { Holding } from "./holdings.js";

/** Names the shape below; change it when an older snapshot can no longer be read. */
export const SNAPSHOT_VERSION = "snapshot-v1";

type SnapshotPrice = Readonly<{ marketSnapshotId: string; unitPrice: string; asOf: string; receivedAt: string; source: string; isFlagged: boolean }>;

export type SnapshotCandidate = Omit<DecisionCandidate, "price"> & Readonly<{
  /** In the units of the day of the snapshot. */
  price: SnapshotPrice | null;
  /** Only of what was let through; nothing else is scored. */
  metrics: Readonly<Partial<Record<MetricType, ScoringMetric>>>;
}>;

export type SnapshotHolding = Omit<Holding, "valueMinor" | "pricedAt"> & Readonly<{ value: string; pricedAt: string | null }>;

/**
 * Everything that a decision is based on, as plain JSON with every amount in
 * Rupiah. The decision is made from this and from nothing else, so it can be
 * made again after prices, goals, and settings have changed.
 */
export type DecisionSnapshot = Readonly<{
  version: string;
  /** The policy that judges it. */
  policyVersion: string;
  evaluatedAt: string;
  /** The same moment as a date in Jakarta. */
  today: string;
  neededBy: string;
  /** What `neededBy` follows from. */
  neededByFrom: "goal" | "request" | "questionnaire";
  /** Null when the money is for all active goals together. */
  goal: Readonly<{ id: string; name: string; status: string; targetDate: string }> | null;
  request: Readonly<{ amount: string; confirmedFreeCash: string; committedPurchases: string; assetClasses: readonly InstrumentClass[] | null; instrumentIds: readonly string[] | null }>;
  finances: Readonly<{
    version: number;
    since: string;
    monthlyExpenses: string;
    emergencyFundCurrent: string;
    emergencyFundTarget: string;
    liquidityNeed: string;
    monthlyContribution: string;
  }>;
  risk: Readonly<{ version: number; maxInstrumentRiskLevel: number; knowledgeScore: number; largestLossPercent: number | null }>;
  limits: Readonly<{
    /** 0 when the user kept the defaults. */
    settingsVersion: number;
    cashBuffer: string;
    maxAssetClassExposure: Readonly<Record<string, string>>;
    maxIssuerExposure: string;
    excludedInstrumentIds: readonly string[];
    excludedIssuers: readonly string[];
  }>;
  portfolio: Readonly<{ cash: string; isCashIncomplete: boolean; holdings: readonly SnapshotHolding[] }>;
  /** The signals that counted at that moment. Snapshots from before there were any do not have it. */
  behaviorSignals?: readonly Readonly<{ id: string; type: BehaviorSignalType }>[];
  /** In percent. */
  targetAllocation: TargetAllocation;
  candidates: readonly SnapshotCandidate[];
}>;

const minor = (amount: string) => parseDecimal(amount, MONEY_FRACTION_DIGITS);

export function toDecisionInput(snapshot: DecisionSnapshot): DecisionInput {
  if (snapshot.version !== SNAPSHOT_VERSION) throw new RangeError(`cannot read a snapshot of version ${snapshot.version}`);
  const { evaluatedAt, today, neededBy, goal, request, finances, risk, limits, portfolio, behaviorSignals, targetAllocation, candidates } = snapshot;
  return {
    context: {
      evaluatedAt: new Date(evaluatedAt),
      today,
      neededBy,
      goalStatus: goal?.status ?? null,
      cash: {
        periodBudgetMinor: minor(request.amount),
        confirmedFreeCashMinor: minor(request.confirmedFreeCash),
        upcomingNeedMinor: minor(finances.liquidityNeed),
        committedPurchasesMinor: minor(request.committedPurchases),
        requiredCashBufferMinor: minor(limits.cashBuffer),
        monthlyExpensesMinor: minor(finances.monthlyExpenses),
        emergencyFundCurrentMinor: minor(finances.emergencyFundCurrent),
        emergencyFundTargetMinor: minor(finances.emergencyFundTarget),
      },
      portfolio: {
        cashMinor: minor(portfolio.cash),
        positions: portfolio.holdings.map(({ value, pricedAt, ...holding }) => ({ ...holding, valueMinor: minor(value), pricedAt: pricedAt === null ? null : new Date(pricedAt) })),
      },
      maxInstrumentRiskLevel: risk.maxInstrumentRiskLevel,
      knowledgeScore: risk.knowledgeScore,
      limits,
      behaviorSignals: behaviorSignals?.map(({ type }) => type),
    },
    assetClasses: request.assetClasses,
    // The metrics stay on them, where nothing looks at them.
    candidates: candidates.map(({ price, ...candidate }) => ({ ...candidate, price: price && { unitPrice: price.unitPrice, asOf: new Date(price.asOf), isFlagged: price.isFlagged } })),
    metrics: new Map(candidates.map(({ id, metrics }) => [id, new Map(Object.entries(metrics) as [MetricType, ScoringMetric][])])),
    targetAllocation,
    monthlyContributionMinor: minor(finances.monthlyContribution),
    isCashIncomplete: portfolio.isCashIncomplete,
    baselineSince: finances.since,
  };
}
