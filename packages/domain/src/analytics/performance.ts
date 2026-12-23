import { assertNonNegative } from "../internal/assertions.js";

/** Names the rules in this file; change it when the same input gives another result. */
export const PERFORMANCE_FORMULA_VERSION = "performance-v1";

/** Holidays count as days without a change, so a year has every weekday. */
const WEEKDAYS_PER_YEAR = 261;
const DAYS_PER_YEAR = 365.2425;
const SHORTEST_YEAR = 365;
/** About a month. With fewer returns the spread says more about chance than about the portfolio. */
export const MINIMUM_VOLATILITY_RETURNS = 20;

export type PerformanceDay = Readonly<{
  /** Calendar date, such as 2026-12-31. */
  date: string;
  /** Holdings and cash at the end of the day. */
  valueMinor: bigint;
  depositsMinor: bigint;
  withdrawalsMinor: bigint;
}>;

export type PortfolioPerformance = Readonly<{
  /** Days that had money to earn something with. */
  investedDays: number;
  /** Null when there never was any money. */
  totalReturn: number | null;
  /** Null for less than a year. */
  annualizedReturn: number | null;
  /** How far the return of one weekday usually is from the average. */
  dailyVolatility: number | null;
  /** Null for less than a year. */
  annualizedVolatility: number | null;
  /** Largest fall of the return index, which deposits and withdrawals do not move. */
  maxDrawdown: Readonly<{ ratio: number; peakDate: string; troughDate: string }> | null;
}>;

const isWeekend = (date: string) => [0, 6].includes(new Date(date).getUTCDay());

function sampleStandardDeviation(values: readonly number[]): number {
  const mean = values.reduce((total, value) => total + value, 0) / values.length;
  return Math.sqrt(values.reduce((total, value) => total + (value - mean) ** 2, 0) / (values.length - 1));
}

/**
 * Time-weighted, so the size and moment of deposits do not count as a result.
 * Money that comes in works from the start of its day and money that goes out
 * until the end of it. That way neither a large deposit nor selling everything
 * distorts the return of its day.
 *
 * A day without money has no return: the index waits until there is money
 * again. `opening` is the state before the first day.
 */
export function calculatePortfolioPerformance(
  opening: Readonly<{ date: string; valueMinor: bigint }>,
  days: readonly PerformanceDay[],
): PortfolioPerformance {
  assertNonNegative(opening.valueMinor, "opening.valueMinor");
  let previous = opening;
  let investedDays = 0;
  let index = 1;
  let peak = { index: 1, date: opening.date };
  let maxDrawdown = { ratio: 0, peakDate: opening.date, troughDate: opening.date };
  const weekdayReturns: number[] = [];
  let sinceWeekday: number | undefined;

  for (const day of days) {
    assertNonNegative(day.valueMinor, "valueMinor");
    assertNonNegative(day.depositsMinor, "depositsMinor");
    assertNonNegative(day.withdrawalsMinor, "withdrawalsMinor");
    if (day.date < previous.date || (day.date === previous.date && previous !== opening)) {
      throw new RangeError("days must be in order and appear once");
    }
    const invested = previous.valueMinor + day.depositsMinor;
    previous = day;
    if (invested > 0n) {
      investedDays += 1;
      const growth = Number(day.valueMinor + day.withdrawalsMinor) / Number(invested);
      index *= growth;
      sinceWeekday = (sinceWeekday ?? 1) * growth;
      if (index > peak.index) peak = { index, date: day.date };
      const ratio = index / peak.index - 1;
      if (ratio < maxDrawdown.ratio) maxDrawdown = { ratio, peakDate: peak.date, troughDate: day.date };
    }
    // Funds and shares do not change on weekends; what does happen then counts for Monday.
    if (sinceWeekday !== undefined && !isWeekend(day.date)) {
      weekdayReturns.push(sinceWeekday - 1);
      sinceWeekday = undefined;
    }
  }

  const isYear = investedDays >= SHORTEST_YEAR;
  const dailyVolatility = weekdayReturns.length < MINIMUM_VOLATILITY_RETURNS ? null : sampleStandardDeviation(weekdayReturns);
  return {
    investedDays,
    totalReturn: investedDays === 0 ? null : index - 1,
    annualizedReturn: isYear ? index ** (DAYS_PER_YEAR / investedDays) - 1 : null,
    dailyVolatility,
    annualizedVolatility: isYear && dailyVolatility !== null ? dailyVolatility * Math.sqrt(WEEKDAYS_PER_YEAR) : null,
    maxDrawdown: investedDays === 0 ? null : maxDrawdown,
  };
}
