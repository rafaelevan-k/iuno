import type { ProcessCheck, TradeOutcome } from "@iuno/contracts";
import {
  DecisionRepository,
  FinancialProfileRepository,
  JournalRepository,
  MetricRepository,
  PortfolioRepository,
  PriceRepository,
  RiskAssessmentRepository,
  type IunoDatabase,
  type OutcomeReviewDetailRow,
  type PortfolioTransactionRow,
} from "@iuno/db";
import { assumeMissingDeposits } from "@iuno/domain/analytics";
import { formatMetricValue, type PricePoint } from "@iuno/domain/metrics";
import { adjustUnitPrice, listSales } from "@iuno/domain/portfolio";
import { checkProcess, measurePurchase, measureSale, REVIEW_RULES, type DecisionFacts, type TradeOutcome as Measured } from "@iuno/domain/reviews";

import { toUnitActions } from "../instruments/corporate-actions.js";
import { toDailyPrices } from "../instruments/metrics.js";
import { factsOf } from "../instruments/service.js";
import { jakartaDateOf, startOfJakartaDate } from "../jakarta-time.js";
import { moneyToMinor, parseUnitPrice } from "../portfolio/amounts.js";
import { closeOf, listCashDays } from "../portfolio/daily-values.js";
import { asCostBasisTransaction } from "../portfolio/sales-covered.js";
import { StoredPauseSchema } from "../recommendations/record.js";
import { describeOutcome, toProcessCheck } from "./texts.js";

const DAY_MS = 86_400_000;
/** A benchmark may have its last price some days before a trade. */
const EARLIER_PRICES_DAYS = 30;

type Trade = { row: PortfolioTransactionRow; instrument: NonNullable<PortfolioTransactionRow["instrument"]>; side: "buy" | "sell"; date: string };
type About = Pick<OutcomeReviewDetailRow, "entry" | "decision">;

const isTrade = (trade: Trade | null): trade is Trade => trade !== null;

function toTrade(row: PortfolioTransactionRow): Trade | null {
  const trade = asCostBasisTransaction(row, row.id);
  return trade === null || row.instrument === null ? null : { row, instrument: row.instrument, side: trade.side, date: jakartaDateOf(row.occurredAt) };
}

/** What was done because of the decision. An entry about an instrument is about what was traded in the days around it. */
function findTrades(trades: readonly Trade[], { entry, decision }: About): Trade[] {
  if (entry !== null && entry.transactionId !== null) return trades.filter(({ row }) => row.id === entry.transactionId);
  const recommendationId = entry?.recommendationId ?? decision?.recommendationId;
  if (recommendationId != null) return trades.filter(({ row }) => row.recommendationId === recommendationId);
  if (entry === null || entry.instrumentId === null) return [];
  const writtenOn = Date.parse(jakartaDateOf(entry.createdAt));
  return trades.filter(({ instrument, date }) => instrument.id === entry.instrumentId && Math.abs(Date.parse(date) - writtenOn) <= REVIEW_RULES.reasonWithinDays * DAY_MS);
}

/** How a decision was made and what became of it, as far as that is known at `now`. */
export async function describeCase(
  db: IunoDatabase,
  userId: string,
  about: About,
  { now, triggersChecked }: { now: Date; triggersChecked: boolean | null },
): Promise<{ process: ProcessCheck[]; outcomes: TradeOutcome[] }> {
  const rows = await new PortfolioRepository(db, userId).listActiveLedger(now);
  const trades = findTrades(rows.map(toTrade).filter(isTrade), about);
  const recommendationIds = [...new Set([about.entry?.recommendationId, about.decision?.recommendationId, ...trades.map(({ row }) => row.recommendationId)].filter((id) => id != null))];
  const { pause, reasons } = await readDecisions(db, userId, recommendationIds);
  const findings = checkProcess({
    trades: await withRisk(db, userId, trades),
    months: await listMonths(db, userId, rows, trades),
    reasonWrittenOn: [...reasons, ...await listEntryDates(db, userId, trades, recommendationIds)].sort()[0] ?? null,
    pause,
    triggersChecked,
  });
  const names = new Map(trades.map(({ instrument }) => [instrument.id, instrument.name]));
  return {
    process: findings.map((finding) => toProcessCheck(finding, (id) => names.get(id) ?? "instrumen ini")),
    outcomes: await measureOutcomes(db, userId, { rows, trades, now }),
  };
}

/** Compared with the risk profile as it was at the end of the day of each trade. */
async function withRisk(db: IunoDatabase, userId: string, trades: readonly Trade[]): Promise<DecisionFacts["trades"]> {
  const latest = trades.map(({ date }) => date).sort().at(-1);
  const assessments = latest === undefined ? [] : await new RiskAssessmentRepository(db, userId).listEffective(closeOf(latest));
  return trades.map(({ side, date, instrument }) => {
    const assessment = assessments.find(({ effectiveFrom }) => effectiveFrom <= closeOf(date));
    return { side, date, instrumentId: instrument.id, riskLevel: factsOf(instrument).riskLevel, riskLimit: side === "buy" ? assessment?.maxInstrumentRiskLevel ?? null : null };
  });
}

async function listMonths(db: IunoDatabase, userId: string, rows: readonly PortfolioTransactionRow[], trades: readonly Trade[]): Promise<DecisionFacts["months"]> {
  /** The last purchase of each month. */
  const last = new Map(trades.filter(({ side }) => side === "buy").map(({ date }) => [date.slice(0, 7), date]));
  const latest = [...last.values()].at(-1);
  if (latest === undefined) return [];
  // Money that was spent without a deposit in the ledger was new money as well.
  const days = assumeMissingDeposits(listCashDays(rows, latest));
  const profiles = await new FinancialProfileRepository(db, userId).listEffective(closeOf(latest));
  return [...last].map(([month, date]) => {
    const newMoneyMinor = days.filter((day) => day.date.startsWith(month) && day.date <= date).reduce((total, { depositsMinor, withdrawalsMinor }) => total + depositsMinor - withdrawalsMinor, 0n);
    // What was written down later was no budget to keep to at that time.
    const baseline = profiles.find(({ effectiveFrom, recordedAt }) => effectiveFrom <= closeOf(date) && recordedAt <= closeOf(date));
    return { month, newMoneyMinor, budgetMinor: baseline === undefined ? null : moneyToMinor(baseline.investableBudget) };
  });
}

/** When something was written in the journal about these trades, or about the recommendation behind them. */
async function listEntryDates(db: IunoDatabase, userId: string, trades: readonly Trade[], recommendationIds: readonly string[]): Promise<string[]> {
  if (trades.length === 0) return [];
  const [tradeIds, instrumentIds] = [new Set(trades.map(({ row }) => row.id)), new Set(trades.map(({ instrument }) => instrument.id))];
  const entries = await new JournalRepository(db, userId).listEmotions();
  return entries
    // One about another trade in the same instrument is no reason for this one.
    .filter(({ transactionId, recommendationId, instrumentId }) => transactionId !== null
      ? tradeIds.has(transactionId)
      : (recommendationId !== null && recommendationIds.includes(recommendationId)) || (instrumentId !== null && instrumentIds.has(instrumentId)))
    .map(({ createdAt }) => jakartaDateOf(createdAt));
}

/** Whether a pause was waited for, and the days on which a reason was given for accepting. */
async function readDecisions(db: IunoDatabase, userId: string, recommendationIds: readonly string[]): Promise<{ pause: DecisionFacts["pause"]; reasons: string[] }> {
  const repository = new DecisionRepository(db, userId);
  const pauses: DecisionFacts["pause"][] = [];
  const reasons: string[] = [];
  for (const id of recommendationIds) {
    const recommendation = await repository.findRecommendation(id);
    if (recommendation === undefined) continue;
    const accepted = (await repository.list(id)).filter(({ decision }) => decision === "accept");
    reasons.push(...accepted.filter(({ reason }) => reason !== null).map(({ decidedAt }) => jakartaDateOf(decidedAt)));
    const { pausedUntil } = StoredPauseSchema.parse(recommendation.explanation);
    if (pausedUntil === null || accepted.length === 0) continue;
    if (accepted.some((decision) => decision.pausedUntil !== null)) pauses.push("skipped");
    else pauses.push(accepted.some(({ decidedAt }) => decidedAt.getTime() < Date.parse(pausedUntil)) ? "lifted" : "waited");
  }
  // Of several recommendations, the one that was hurried says the most.
  return { pause: (["skipped", "waited", "lifted"] as const).find((pause) => pauses.includes(pause)) ?? null, reasons };
}

async function measureOutcomes(
  db: IunoDatabase,
  userId: string,
  { rows, trades, now }: { rows: readonly PortfolioTransactionRow[]; trades: readonly Trade[]; now: Date },
): Promise<TradeOutcome[]> {
  if (trades.length === 0) return [];
  const catalog = new MetricRepository(db);
  const benchmarkIds = await catalog.findBenchmarks(trades.flatMap(({ instrument }) => {
    const { benchmark } = factsOf(instrument);
    return benchmark === null ? [] : [{ instrumentId: instrument.id, benchmark }];
  }));

  const portfolio = new PortfolioRepository(db, userId);
  const isInEffect = ({ effectiveDate }: { effectiveDate: string }) => startOfJakartaDate(effectiveDate) <= now;
  const ids = [...new Set([...trades.map(({ instrument }) => instrument.id), ...benchmarkIds.values()])];
  const ownActions = toUnitActions((await portfolio.listCorporateActions()).filter(isInEffect));
  const actions = toUnitActions((await catalog.listCorporateActions(ids)).filter(isInEffect));
  const sales = new Map(listSales(rows.flatMap((row) => asCostBasisTransaction(row, row.id) ?? []), ownActions).map((sale) => [sale.transactionId, sale]));
  const starts = trades.map(({ row }) => Date.parse(sales.get(row.id)?.heldSince ?? row.occurredAt.toISOString()));
  const priceRows = (await new PriceRepository(db, userId).listUnitPrices(ids, new Date(Math.min(...starts) - EARLIER_PRICES_DAYS * DAY_MS))).filter(({ asOf }) => asOf <= now);
  const prices = new Map<string, readonly PricePoint[]>(ids.map((id) => [id, toDailyPrices(id, priceRows, actions, now)]));

  return trades.map(({ row, instrument, side, date }): TradeOutcome => {
    const { benchmark, horizonMonthsMinimum: horizonMonths } = factsOf(instrument);
    const context = { benchmark: prices.get(benchmarkIds.get(instrument.id) ?? "") ?? [], horizonMonths };
    const sale = sales.get(row.id);
    const from = sale === undefined ? date : jakartaDateOf(new Date(sale.heldSince));
    let measured: Measured | null = null;
    if (sale !== undefined) {
      measured = measureSale({ ...context, heldSince: from, soldOn: date, costMinor: sale.costMinor, netProceedsMinor: sale.netProceedsMinor });
    } else if (row.unitPrice !== null) {
      const paid = adjustUnitPrice(parseUnitPrice(row.unitPrice), { pricedAt: row.occurredAt, wantedAt: now }, actions.filter(({ instrumentId }) => instrumentId === instrument.id));
      measured = measurePurchase({ ...context, bought: { date, unitPrice: paid }, prices: prices.get(instrument.id) ?? [], through: jakartaDateOf(now) });
    }
    const period = { side, from, to: measured?.to ?? null, isShortPeriod: measured?.isShortPeriod ?? true };
    return {
      transactionId: row.id,
      instrument: { id: instrument.id, assetClass: instrument.assetClass as TradeOutcome["instrument"]["assetClass"], symbol: instrument.symbol, name: instrument.name },
      ...period,
      returnPercent: measured === null ? null : formatMetricValue(measured.returnPercent),
      benchmark: benchmark === null ? null : { name: benchmark, returnPercent: measured?.benchmarkPercent == null ? null : formatMetricValue(measured.benchmarkPercent) },
      context: describeOutcome(period),
    };
  });
}
