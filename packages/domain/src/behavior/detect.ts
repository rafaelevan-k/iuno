import { formatDecimal } from "../decimal/index.js";
import type { InstrumentClass } from "../instruments/index.js";
import { addDays, daysBetween } from "../internal/calendar.js";
import { changeBetween, formatMetricValue, type PricePoint } from "../metrics/index.js";
import { calculateHoldingsCostBasis, listSales, MONEY_FRACTION_DIGITS, type PortfolioTransaction, type UnitAction } from "../portfolio/index.js";
import type { BehaviorEvidence } from "./evidence.js";
import { judgeEvidence, type Observations } from "./judge.js";
import { BEHAVIOR_RULES, BEHAVIOR_SIGNAL_TYPES, type BehaviorSignalType } from "./rules.js";

/** Dates are in the time zone of the user, moments are ISO instants. */
export type BehaviorData = Readonly<{
  today: string;
  /** Oldest first. */
  trades: readonly (PortfolioTransaction & Readonly<{ date: string; recommendationId: string | null }>)[];
  unitActions: readonly UnitAction[];
  instruments: ReadonlyMap<string, Readonly<{ assetClass: InstrumentClass; riskLevel: number | null }>>;
  /** Oldest first, in the units of today. */
  prices: ReadonlyMap<string, readonly PricePoint[]>;
  /** Null when there is no journal to write a thesis in. */
  journal: readonly Readonly<{ id: string; instrumentId: string | null; transactionId: string | null; date: string; emotion: string | null }>[] | null;
  /** The last decision about each recommendation that was accepted. */
  decisions: readonly Readonly<{ recommendationId: string; emotion: string | null }>[];
  /** Below zero for money that was taken out. */
  deposits: readonly Readonly<{ occurredAt: string; date: string; amountMinor: bigint }>[];
  /** Only what happened since then is compared with it. */
  baseline: Readonly<{ since: Date; budgetMinor: bigint; remainingCashMinor: bigint }> | null;
  assessment: Readonly<{ since: Date; maxInstrumentRiskLevel: number }> | null;
}>;

type Trade = BehaviorData["trades"][number];
/** Tells whether the user said that this does not count. */
type IsLeftOut = (key: string) => boolean;
type Detector = (data: BehaviorData, isLeftOut: IsLeftOut) => Observations;

export type BehaviorFinding = Observations & Readonly<{ confidence: number }>;

const DAY_MS = 86_400_000;
const NOTHING: Observations = { evidence: [], considered: 0 };
const percent = (value: number) => formatMetricValue(Number(value.toFixed(2)));
const isSince = (occurredAt: string, since: Date) => Date.parse(occurredAt) >= since.getTime();

/** One order can be filled in parts, so the same thing on the same day is one decision. */
const isSameDecision = (one: Trade, other: Trade) => one.instrumentId === other.instrumentId && one.side === other.side && one.date === other.date;

const tradeKey = (transactionId: string) => `transaction:${transactionId}`;

/** The first part of every decision that still counts. */
const recentTrades = ({ today, trades }: BehaviorData, days: number, isLeftOut: IsLeftOut) => {
  const since = addDays(today, -days);
  const known = new Set<string>();
  return trades.filter((trade) => {
    const decision = `${trade.instrumentId} ${trade.side} ${trade.date}`;
    if (known.has(decision)) return false;
    known.add(decision);
    return trade.date >= since && !isLeftOut(tradeKey(trade.id));
  });
};

const about = ({ id, instrumentId, date }: Trade) => ({ key: tradeKey(id), transactionId: id, instrumentId, date });

const findFomo: Detector = (data, isLeftOut) => {
  const { windowDays, riseDays, sharpRisePercent, noteWithinDays, urgentEmotions } = BEHAVIOR_RULES.fomo;
  const isUrgent = ({ emotion }: Readonly<{ emotion: string | null }>) => (urgentEmotions as readonly (string | null)[]).includes(emotion);
  const evidence: BehaviorEvidence[] = [];
  let considered = 0;
  for (const purchase of recentTrades(data, windowDays, isLeftOut)) {
    if (purchase.side !== "buy") continue;
    const rise = changeBetween(data.prices.get(purchase.instrumentId) ?? [], addDays(purchase.date, -riseDays), purchase.date);
    if (rise === null) continue;
    considered += 1;
    if (rise < sharpRisePercent) continue;
    const parts = data.trades.filter((trade) => isSameDecision(trade, purchase));
    const note = data.journal?.find((entry) => isUrgent(entry) && (entry.transactionId === null
      ? entry.instrumentId === purchase.instrumentId && daysBetween(entry.date, purchase.date) <= noteWithinDays
      : parts.some(({ id }) => id === entry.transactionId)));
    const decision = data.decisions.find((made) => isUrgent(made) && parts.some(({ recommendationId }) => recommendationId === made.recommendationId));
    if (note === undefined && decision === undefined) continue;
    evidence.push({ ...about(purchase), kind: "purchase_after_rise", risePercent: percent(rise), journalEntryId: note?.id ?? null, recommendationId: decision?.recommendationId ?? null });
  }
  return { evidence, considered };
};

const findLossAversion: Detector = (data, isLeftOut) => {
  const { today, trades, unitActions, instruments, journal } = data;
  if (journal === null) return NOTHING;
  const { windowDays, quickSaleDays, lossPercent, holdingDays } = BEHAVIOR_RULES.loss_aversion;
  const outcomes = new Map(listSales(trades, unitActions).map((sale) => [sale.transactionId, sale]));
  const sales = recentTrades(data, windowDays, isLeftOut).filter(({ side }) => side === "sell");
  const quickSales = sales.flatMap((sale): BehaviorEvidence[] => {
    const { soldAt, heldSince, costMinor, netProceedsMinor } = outcomes.get(sale.id)!;
    const heldDays = Math.floor((Date.parse(soldAt) - Date.parse(heldSince)) / DAY_MS);
    const lossMinor = costMinor - netProceedsMinor;
    if (heldDays > quickSaleDays || lossMinor <= 0n || lossMinor * 100n < costMinor * BigInt(lossPercent)) return [];
    return [{ ...about(sale), kind: "quick_loss_sale", heldDays, lossPercent: percent((Number(lossMinor) / Number(costMinor)) * 100) }];
  });

  const instrumentOf = new Map(trades.map(({ id, instrumentId }) => [id, instrumentId]));
  const dateOf = new Map(trades.map(({ id, date }) => [id, date]));
  const withThesis = new Set(journal.flatMap(({ instrumentId, transactionId }) => [instrumentId, transactionId === null ? undefined : instrumentOf.get(transactionId)]));
  const holdings = calculateHoldingsCostBasis(trades, unitActions).flatMap(({ instrumentId, openLots }): BehaviorEvidence[] => {
    const [oldest] = openLots;
    const heldSince = oldest === undefined ? undefined : dateOf.get(oldest.sourceTransactionId);
    const key = `holding:${instrumentId}`;
    // Parking money in the money market takes no thesis.
    const needsNone = ["cash", "money_market_fund"].includes(instruments.get(instrumentId)?.assetClass ?? "");
    if (heldSince === undefined || heldSince > addDays(today, -holdingDays) || needsNone || withThesis.has(instrumentId) || isLeftOut(key)) return [];
    return [{ key, kind: "holding_without_thesis", instrumentId, heldSince }];
  });
  return { evidence: [...quickSales, ...holdings], considered: sales.length };
};

const findRecencyBias: Detector = (data, isLeftOut) => {
  const { windowDays, recentDays, compareDays, movePercent } = BEHAVIOR_RULES.recency_bias;
  const evidence: BehaviorEvidence[] = [];
  let considered = 0;
  for (const trade of recentTrades(data, windowDays, isLeftOut)) {
    const prices = data.prices.get(trade.instrumentId) ?? [];
    const recentFrom = addDays(trade.date, -recentDays);
    const recent = changeBetween(prices, recentFrom, trade.date);
    const earlier = changeBetween(prices, addDays(trade.date, -compareDays), recentFrom);
    if (recent === null || earlier === null) continue;
    considered += 1;
    const follows = trade.side === "buy" ? recent >= movePercent && earlier <= 0 : recent <= -movePercent && earlier >= 0;
    if (follows) evidence.push({ ...about(trade), kind: "recent_trend_trade", side: trade.side, recentPercent: percent(recent), earlierPercent: percent(earlier) });
  }
  return { evidence, considered };
};

const findRiskDrift: Detector = (data, isLeftOut) => {
  const { assessment, instruments } = data;
  if (assessment === null) return NOTHING;
  const purchases = recentTrades(data, BEHAVIOR_RULES.risk_drift.windowDays, isLeftOut).flatMap((trade) => {
    const riskLevel = instruments.get(trade.instrumentId)?.riskLevel ?? null;
    return trade.side === "buy" && riskLevel !== null && isSince(trade.occurredAt, assessment.since) ? [{ trade, riskLevel }] : [];
  });
  const limit = assessment.maxInstrumentRiskLevel;
  return {
    evidence: purchases.filter(({ riskLevel }) => riskLevel > limit).map(({ trade, riskLevel }) => ({ ...about(trade), kind: "purchase_above_risk_limit", riskLevel, limit })),
    considered: purchases.length,
  };
};

const findBudgetDrift: Detector = ({ today, deposits, baseline }, isLeftOut) => {
  if (baseline === null) return NOTHING;
  const { months, tolerancePercent } = BEHAVIOR_RULES.budget_drift;
  const { budgetMinor, remainingCashMinor } = baseline;
  const [year = 0, month = 0] = today.split("-").map(Number);
  const money = (minor: bigint) => formatDecimal(minor, MONEY_FRACTION_DIGITS);
  const recent = Array.from({ length: months }, (_, index) => new Date(Date.UTC(year, month - months + index, 1)).toISOString().slice(0, 7))
    .filter((name) => !isLeftOut(`month:${name}`));
  const totals = new Map<string, bigint>();
  for (const { occurredAt, date, amountMinor } of deposits) {
    if (isSince(occurredAt, baseline.since)) totals.set(date.slice(0, 7), (totals.get(date.slice(0, 7)) ?? 0n) + amountMinor);
  }
  return {
    evidence: recent.flatMap((name): BehaviorEvidence[] => {
      const depositedMinor = totals.get(name) ?? 0n;
      const exceedsRemainingCash = depositedMinor > (remainingCashMinor > 0n ? remainingCashMinor : 0n);
      const exceedsBudget = depositedMinor * 100n > budgetMinor * BigInt(100 + tolerancePercent);
      if (!exceedsBudget && !exceedsRemainingCash) return [];
      return [{ key: `month:${name}`, kind: "month_over_budget", month: name, deposited: money(depositedMinor), budget: money(budgetMinor), exceedsRemainingCash }];
    }),
    considered: recent.length,
  };
};

const DETECTORS: Readonly<Record<BehaviorSignalType, Detector>> = {
  fomo: findFomo,
  loss_aversion: findLossAversion,
  recency_bias: findRecencyBias,
  risk_drift: findRiskDrift,
  budget_drift: findBudgetDrift,
};

/**
 * Looks for each pattern and gives the ones that there is enough evidence for.
 * `leftOut` holds the keys of evidence that the user said does not count.
 */
export function detectBehavior(data: BehaviorData, leftOut: Readonly<Partial<Record<BehaviorSignalType, ReadonlySet<string>>>> = {}): ReadonlyMap<BehaviorSignalType, BehaviorFinding> {
  return new Map(BEHAVIOR_SIGNAL_TYPES.flatMap((type): [BehaviorSignalType, BehaviorFinding][] => {
    const observations = DETECTORS[type](data, (key) => leftOut[type]?.has(key) ?? false);
    const confidence = judgeEvidence(type, observations);
    return confidence === null ? [] : [[type, { ...observations, confidence }]];
  }));
}
