import type { PortfolioTransactionType, PriceCoverage } from "@iuno/contracts";
import type { CorporateActionRow, LatestMarketSnapshotRow, PortfolioTransactionRow } from "@iuno/db";
import type { CashDay } from "@iuno/domain/analytics";
import { calculateHoldingsAt, calculateIncomeAndCosts, type IncomeAndCosts } from "@iuno/domain/portfolio";
import type { PriceMaxAge } from "@iuno/domain/prices";

import { toUnitActions } from "../instruments/corporate-actions.js";
import { endOfJakartaDate, jakartaDateOf } from "../jakarta-time.js";
import { moneyToMinor } from "./amounts.js";
import { asCostBasisTransaction } from "./sales-covered.js";
import { valueHoldings, type ValuedPosition } from "./valuation.js";

const DAY_MS = 86_400_000;

/** Every calendar date from the first to the last, both included. */
export function datesBetween(from: string, to: string): string[] {
  const start = Date.parse(from);
  const count = Math.max(0, (Date.parse(to) - start) / DAY_MS + 1);
  return Array.from({ length: count }, (_, index) => new Date(start + index * DAY_MS).toISOString().slice(0, 10));
}

/** The last moment of the date in Jakarta. */
export const closeOf = (date: string): Date => new Date(endOfJakartaDate(date).getTime() - 1);

/** The cash of every day from the first entry on. `rows` go from early to late. */
export function listCashDays(rows: readonly PortfolioTransactionRow[], to: string): CashDay[] {
  const first = rows[0];
  if (first === undefined) return [];
  let balanceMinor = 0n;
  let next = 0;
  return datesBetween(jakartaDateOf(first.occurredAt), to).map((date) => {
    let [depositsMinor, withdrawalsMinor] = [0n, 0n];
    for (let row = rows[next]; row !== undefined && jakartaDateOf(row.occurredAt) === date; row = rows[next += 1]) {
      const cashMinor = moneyToMinor(row.cashAmount);
      balanceMinor += cashMinor;
      if (row.type === "cash_deposit") depositsMinor += cashMinor;
      if (row.type === "cash_withdrawal") withdrawalsMinor -= cashMinor;
    }
    return { date, balanceMinor, depositsMinor, withdrawalsMinor };
  });
}

export type DayValue = {
  date: string;
  valuedAt: Date;
  positions: ValuedPosition[];
  holdingsMinor: bigint;
  investedMinor: bigint;
  realizedMinor: bigint;
  priceCoverage: PriceCoverage;
  /** Everything an instrument has paid and cost so far. */
  incomeAndCostsOf: (instrumentId: string) => IncomeAndCosts;
};

export type DailyValueInput = {
  /** From early to late. */
  rows: readonly PortfolioTransactionRow[];
  corporateActions: readonly CorporateActionRow[];
  /** From early to late. Of the prices for one moment, the last one counts. */
  prices: readonly LatestMarketSnapshotRow[];
  dates: readonly string[];
  /** The current day is valued at this moment instead of its end. */
  now: Date;
  priceMaxAge?: PriceMaxAge | undefined;
};

const NOTHING: IncomeAndCosts = { dividendsMinor: 0n, couponsMinor: 0n, feesMinor: 0n, taxesMinor: 0n };

export const isPriceCurrent = ({ priceQuality }: ValuedPosition) => priceQuality === "valid" || priceQuality === "warning";

function describeCoverage(positions: readonly ValuedPosition[]): PriceCoverage {
  const current = positions.filter(isPriceCurrent).length;
  if (current === positions.length) return "complete";
  return current === 0 ? "none" : "partial";
}

/** Values the holdings on each of these dates, which go from early to late, exactly as the summary of that moment does. */
export function valueDays({ rows, corporateActions, prices, dates, now, priceMaxAge }: DailyValueInput): DayValue[] {
  const moments = dates.map((date) => new Date(Math.min(closeOf(date).getTime(), now.getTime())));
  const unitActions = toUnitActions(corporateActions);
  const holdings = calculateHoldingsAt(
    rows.map((row) => asCostBasisTransaction(row, row.id)).filter((row) => row !== null),
    unitActions,
    moments,
  );
  const instruments = new Map(rows.flatMap(({ instrument }) => instrument === null ? [] : [[instrument.id, instrument] as const]));
  const latestPrices = new Map<string, LatestMarketSnapshotRow>();
  const lastTrades = new Map<string, PortfolioTransactionRow>();
  const income = new Map<string, IncomeAndCosts>();
  let [nextPrice, nextRow] = [0, 0];

  return dates.map((date, index) => {
    const valuedAt = moments[index] as Date;
    for (let price = prices[nextPrice]; price !== undefined && price.asOf <= valuedAt; price = prices[nextPrice += 1]) latestPrices.set(price.instrumentId, price);
    for (let row = rows[nextRow]; row !== undefined && row.occurredAt <= valuedAt; row = rows[nextRow += 1]) {
      if (row.instrument === null) continue;
      if (row.unitPrice !== null) lastTrades.set(row.instrument.id, row);
      income.set(row.instrument.id, addUp(income.get(row.instrument.id) ?? NOTHING, row));
    }
    const incomeSoFar = new Map(income);
    const held = holdings[index] ?? [];
    const positions = valueHoldings(held, {
      valuedAt, instruments, corporateActions, unitActions, priceMaxAge,
      priceOf: (id) => latestPrices.get(id),
      lastTradeOf: (id) => lastTrades.get(id),
    });
    return {
      date,
      valuedAt,
      positions,
      holdingsMinor: positions.reduce((sum, { currentValue }) => sum + currentValue, 0n),
      investedMinor: positions.reduce((sum, { holding }) => sum + holding.costBasisMinor, 0n),
      realizedMinor: held.reduce((sum, { realizedPnlMinor }) => sum + realizedPnlMinor, 0n),
      priceCoverage: describeCoverage(positions),
      incomeAndCostsOf: (id) => incomeSoFar.get(id) ?? NOTHING,
    };
  });
}

function addUp(before: IncomeAndCosts, row: PortfolioTransactionRow): IncomeAndCosts {
  const added = calculateIncomeAndCosts([{
    type: row.type as PortfolioTransactionType,
    grossMinor: moneyToMinor(row.grossAmount),
    feeMinor: moneyToMinor(row.feeAmount),
    taxMinor: moneyToMinor(row.taxAmount),
  }]);
  return {
    dividendsMinor: before.dividendsMinor + added.dividendsMinor,
    couponsMinor: before.couponsMinor + added.couponsMinor,
    feesMinor: before.feesMinor + added.feesMinor,
    taxesMinor: before.taxesMinor + added.taxesMinor,
  };
}
