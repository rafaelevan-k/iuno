import type { PerformancePeriod, PortfolioPerformance, PortfolioPerformanceQuery, PriceCoverage } from "@iuno/contracts";
import type { PortfolioRepository, PriceRepository } from "@iuno/db";
import { assumeMissingDeposits, calculatePortfolioPerformance } from "@iuno/domain/analytics";
import { addMonths } from "@iuno/domain/goals";
import type { PriceMaxAge } from "@iuno/domain/prices";

import { jakartaDateOf } from "../jakarta-time.js";
import { moneyFromMinor } from "./amounts.js";
import { closeOf, datesBetween, isPriceCurrent, listCashDays, valueDays } from "./daily-values.js";

const PERIOD_MONTHS: Record<Exclude<PerformancePeriod, "all">, number> = { "1m": 1, "3m": 3, "6m": 6, "1y": 12 };
/** A chart cannot show more than about this many days apart. */
const MOST_DAILY_POINTS = 367;
const WEEK = 7;
const PERCENT_FRACTION_DIGITS = 4;

export interface PerformanceOperations {
  getPerformance(query: PortfolioPerformanceQuery): Promise<PortfolioPerformance>;
}

const formatPercent = (ratio: number) => {
  const text = (ratio * 100).toFixed(PERCENT_FRACTION_DIGITS).replace(/\.?0+$/, "");
  return text === "-0" ? "0" : text;
};
const formatOptionalPercent = (ratio: number | null) => ratio === null ? null : formatPercent(ratio);

function combineCoverage(days: readonly { priceCoverage: PriceCoverage }[]): PriceCoverage {
  const [first = "complete", ...rest] = new Set(days.map(({ priceCoverage }) => priceCoverage));
  return rest.length === 0 ? first : "partial";
}

/**
 * Always calculated from the ledger as it is now, so a correction shows at once.
 * The stored daily values are the record that later facts refer to, and come
 * from the same calculation.
 */
export class PerformanceService implements PerformanceOperations {
  constructor(
    private readonly ledger: Pick<PortfolioRepository, "listActiveLedger" | "listCorporateActions" | "getLatestMarketSnapshots">,
    private readonly prices: Pick<PriceRepository, "listUnitPrices">,
    private readonly priceMaxAge?: PriceMaxAge,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async getPerformance({ period }: PortfolioPerformanceQuery): Promise<PortfolioPerformance> {
    const now = this.now();
    const to = jakartaDateOf(now);
    const rows = await this.ledger.listActiveLedger(now);
    const cashDays = assumeMissingDeposits(listCashDays(rows, to));
    const firstDate = cashDays[0]?.date;
    const start = period === "all" ? undefined : addMonths(to, -PERIOD_MONTHS[period]);
    // Later than the start of the period: then its very first day also counts.
    const beganInPeriod = start === undefined || (firstDate !== undefined && firstDate > start);
    const from = firstDate === undefined ? null : beganInPeriod ? firstDate : start;

    const dates = from === null ? [] : datesBetween(from, to);
    const values = from === null ? [] : await this.valueDates(rows, dates, now);
    const offset = cashDays.length - dates.length;
    let netDepositsMinor = cashDays.slice(0, Math.max(offset, 0)).reduce((sum, day) => sum + day.depositsMinor - day.withdrawalsMinor, 0n);
    const depositsBefore = netDepositsMinor;
    const days = values.map(({ date, holdingsMinor, priceCoverage, positions }, index) => {
      const cash = cashDays[offset + index];
      if (cash === undefined || cash.date !== date) throw new Error("Cash and holdings are not of the same days");
      netDepositsMinor += cash.depositsMinor - cash.withdrawalsMinor;
      return { date, priceCoverage, positions, netDepositsMinor, valueMinor: holdingsMinor + cash.balanceMinor, depositsMinor: cash.depositsMinor, withdrawalsMinor: cash.withdrawalsMinor };
    });

    const [first, last] = [days[0], days.at(-1)];
    const opening = beganInPeriod || first === undefined
      ? { valueMinor: 0n, netDepositsMinor: depositsBefore }
      : first;
    const performance = calculatePortfolioPerformance({ date: from ?? to, valueMinor: opening.valueMinor }, beganInPeriod ? days : days.slice(1));
    const closingMinor = last?.valueMinor ?? 0n;
    const depositedMinor = netDepositsMinor - opening.netDepositsMinor;

    const incomplete = new Map<string, { instrumentId: string; name: string; days: number }>();
    for (const { positions } of days) {
      for (const position of positions) {
        if (isPriceCurrent(position)) continue;
        const { id, name } = position.instrument;
        incomplete.set(id, { instrumentId: id, name, days: (incomplete.get(id)?.days ?? 0) + 1 });
      }
    }

    const interval = days.length > MOST_DAILY_POINTS ? "week" : "day";
    const step = interval === "week" ? WEEK : 1;
    // Counted back from today, which always has a point. So does the first day.
    const shown = [...days.keys()].filter((index) => index === 0 || (days.length - 1 - index) % step === 0);
    return {
      currency: "IDR",
      period,
      from,
      to,
      interval,
      points: shown.flatMap((index, position) => {
        const covered = days.slice((shown[position - 1] ?? -1) + 1, index + 1);
        return covered.slice(-1).map(({ date, valueMinor, netDepositsMinor: deposited }) => ({
          date,
          value: moneyFromMinor(valueMinor),
          netDeposits: moneyFromMinor(deposited),
          priceCoverage: combineCoverage(covered),
        }));
      }),
      openingValue: moneyFromMinor(opening.valueMinor),
      closingValue: moneyFromMinor(closingMinor),
      netDeposits: moneyFromMinor(depositedMinor),
      gain: moneyFromMinor(closingMinor - opening.valueMinor - depositedMinor),
      returnPercent: formatOptionalPercent(performance.totalReturn),
      annualizedReturnPercent: formatOptionalPercent(performance.annualizedReturn),
      dailyVolatilityPercent: formatOptionalPercent(performance.dailyVolatility),
      annualizedVolatilityPercent: formatOptionalPercent(performance.annualizedVolatility),
      maxDrawdown: performance.maxDrawdown && {
        percent: formatPercent(performance.maxDrawdown.ratio),
        peakDate: performance.maxDrawdown.peakDate,
        troughDate: performance.maxDrawdown.troughDate,
      },
      priceCoverage: {
        status: combineCoverage(days),
        completeDays: days.filter(({ priceCoverage }) => priceCoverage === "complete").length,
        totalDays: days.length,
        incomplete: [...incomplete.values()].sort((one, other) => other.days - one.days || one.name.localeCompare(other.name)),
      },
      assumedDeposits: moneyFromMinor(cashDays.at(-1)?.assumedMinor ?? 0n),
    };
  }

  private async valueDates(rows: Awaited<ReturnType<PortfolioRepository["listActiveLedger"]>>, dates: string[], now: Date) {
    const instrumentIds = [...new Set(rows.flatMap(({ instrument }) => instrument === null ? [] : [instrument.id]))];
    // Of everything before the first day, only the last price counts.
    const firstClose = new Date(Math.min(closeOf(dates[0] ?? "").getTime(), now.getTime()));
    const [corporateActions, before, after] = await Promise.all([
      this.ledger.listCorporateActions(),
      this.ledger.getLatestMarketSnapshots(instrumentIds, firstClose),
      this.prices.listUnitPrices(instrumentIds, firstClose),
    ]);
    return valueDays({ rows, corporateActions, prices: [...before, ...after], dates, now, priceMaxAge: this.priceMaxAge });
  }
}
