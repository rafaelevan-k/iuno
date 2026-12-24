import { addDays, addMonths, daysBetween } from "../internal/calendar.js";
import { formatMetricValue, type Metric, type MetricGap, type MetricType } from "./metric.js";

/** The price of one day, in the units of today: prices from before a split must be adjusted. */
export type PricePoint = Readonly<{ date: string; unitPrice: bigint }>;

const DAYS_PER_YEAR = 365.2425;
const WEEKS_PER_YEAR = 52;
/** Holidays can take a week and a half; anything longer makes the first or the last day of a period a guess. */
const TOLERANCE_DAYS = 10;
/** Weeks around public holidays have no price. More gaps than that hide the ups and downs. */
const MINIMUM_WEEKS_WITH_PRICE = 0.9;
const MONTHS_FOR_CONSISTENCY = 36;

/** Prices, oldest first, and the day on which every period ends. */
export type PriceHistory = Readonly<{ points: readonly PricePoint[]; endsOn: string }>;

type Period = {
  endsOn: string;
  opening: PricePoint;
  closing: PricePoint;
  /** From `opening` to `closing`, both included. */
  points: readonly PricePoint[];
};

export const isGap = (found: object): found is MetricGap => "code" in found;
const growth = (from: PricePoint, to: PricePoint) => Number(to.unitPrice) / Number(from.unitPrice);
const inputsOf = (points: readonly PricePoint[]) => points.map(({ date, unitPrice }) => [date, String(unitPrice)]);

/** The last price on or before the day. */
export function priceOn(points: readonly PricePoint[], date: string): PricePoint | undefined {
  let [low, high] = [0, points.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (points[middle]!.date <= date) low = middle + 1;
    else high = middle;
  }
  return points[low - 1];
}

/** How much the price moved between two days, in percent. Null without a price close enough to both. */
export function changeBetween(points: readonly PricePoint[], from: string, to: string): number | null {
  const [opening, closing] = [priceOn(points, from), priceOn(points, to)];
  if (opening === undefined || closing === undefined) return null;
  if (daysBetween(opening.date, from) > TOLERANCE_DAYS || daysBetween(closing.date, to) > TOLERANCE_DAYS) return null;
  return (growth(opening, closing) - 1) * 100;
}

/** What is known until the day `through`, or until the latest price. Later prices do not count. */
export function readHistory(points: readonly PricePoint[], through?: string): PriceHistory | MetricGap {
  const [first, last] = [points[0], points.at(-1)];
  if (first === undefined || last === undefined) return { code: "no_price" };
  const endsOn = through ?? last.date;
  const closing = priceOn(points, endsOn);
  if (closing === undefined) return { code: "short_history", neededFrom: endsOn, firstPriceOn: first.date };
  if (daysBetween(closing.date, endsOn) > TOLERANCE_DAYS) return { code: "sparse_prices", neededFrom: closing.date };
  return { points: points.filter(({ date }) => date <= endsOn), endsOn };
}

/** The last `years` of the history. */
function findPeriod(history: PriceHistory | MetricGap, years: number): Period | MetricGap {
  if (isGap(history)) return history;
  const { points, endsOn } = history;
  const start = addMonths(endsOn, -12 * years);
  const opening = priceOn(points, start);
  if (opening === undefined) return { code: "short_history", neededFrom: start, firstPriceOn: points[0]!.date };
  if (daysBetween(opening.date, start) > TOLERANCE_DAYS) return { code: "sparse_prices", neededFrom: start };
  return { endsOn, opening, closing: points.at(-1)!, points: points.filter(({ date }) => date >= opening.date) };
}

const annualReturn = (opening: PricePoint, closing: PricePoint) =>
  growth(opening, closing) ** (DAYS_PER_YEAR / daysBetween(opening.date, closing.date)) - 1;

/** The price at the end of each week, oldest first. A week without a price keeps the one before it. */
function weeklyPrices({ endsOn, points }: Period, years: number): PricePoint[] | null {
  const weeks: PricePoint[] = [];
  let withPrice = 0;
  for (let back = years * WEEKS_PER_YEAR; back >= 0; back -= 1) {
    const end = addDays(endsOn, -7 * back);
    const price = priceOn(points, end);
    if (price === undefined) return null;
    if (daysBetween(price.date, end) < 7) withPrice += 1;
    weeks.push(price);
  }
  return withPrice >= weeks.length * MINIMUM_WEEKS_WITH_PRICE ? weeks : null;
}

function annualVolatility(weeks: readonly PricePoint[]): number {
  const returns = weeks.slice(1).map((week, index) => growth(weeks[index]!, week) - 1);
  const mean = returns.reduce((total, value) => total + value, 0) / returns.length;
  const variance = returns.reduce((total, value) => total + (value - mean) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(variance * WEEKS_PER_YEAR);
}

/** The deepest fall from an earlier peak, as a negative number. */
function maxDrawdown(points: readonly PricePoint[]): number {
  let peak = points[0]!;
  let deepest = 0;
  for (const point of points) {
    if (point.unitPrice > peak.unitPrice) peak = point;
    deepest = Math.min(deepest, growth(peak, point) - 1);
  }
  return deepest;
}

/** `points` are the prices that the value follows from, and no others. */
const measured = (type: MetricType, { opening, closing }: Period, value: number, points: readonly PricePoint[]): Metric =>
  ({ type, value: formatMetricValue(value * 100), from: opening.date, asOf: closing.date, basedOn: "prices", inputs: inputsOf(points) });

/** Return, spread, and deepest fall over periods that end with the history. Dividends are not in the price, so they are not counted. */
export function calculatePriceMetrics(history: PriceHistory | MetricGap): Metric[] {
  const returns = ([1, 3, 5] as const).map((years): Metric => {
    const type = `return_${years}y` as const;
    const period = findPeriod(history, years);
    if (isGap(period)) return { type, gap: period };
    const { opening, closing } = period;
    return measured(type, period, annualReturn(opening, closing), [opening, closing]);
  });
  const risks = ([1, 3] as const).flatMap((years): Metric[] => {
    const types = [`volatility_${years}y`, `max_drawdown_${years}y`] as const;
    const period = findPeriod(history, years);
    const weeks = isGap(period) ? null : weeklyPrices(period, years);
    if (isGap(period) || weeks === null) {
      const gap: MetricGap = isGap(period) ? period : { code: "sparse_prices", neededFrom: period.opening.date };
      return types.map((type) => ({ type, gap }));
    }
    return [measured(types[0], period, annualVolatility(weeks), weeks), measured(types[1], period, maxDrawdown(period.points), period.points)];
  });
  return [...returns, ...risks];
}

/** The share of the last 36 full months in which the price went up. */
export function calculatePositiveMonths(history: PriceHistory | MetricGap): Metric {
  const type = "positive_months_3y";
  if (isGap(history)) return { type, gap: history };
  const { points, endsOn } = history;
  // The last month may not be over yet.
  const currentMonth = `${endsOn.slice(0, 7)}-01`;
  const neededFrom = addMonths(currentMonth, -MONTHS_FOR_CONSISTENCY - 1);
  const closings: PricePoint[] = [];
  for (let back = MONTHS_FOR_CONSISTENCY; back >= 0; back -= 1) {
    const closing = priceOn(points, addDays(addMonths(currentMonth, -back), -1));
    const month = addMonths(currentMonth, -back - 1);
    if (closing === undefined) return { type, gap: { code: "short_history", neededFrom, firstPriceOn: points[0]!.date } };
    if (closing.date < month) return { type, gap: { code: "sparse_prices", neededFrom } };
    closings.push(closing);
  }
  const positive = closings.slice(1).filter((closing, index) => closing.unitPrice > closings[index]!.unitPrice).length;
  return { type, value: formatMetricValue((positive / MONTHS_FOR_CONSISTENCY) * 100), from: closings[0]!.date, asOf: closings.at(-1)!.date, basedOn: "prices", inputs: inputsOf(closings) };
}

/**
 * How much more the instrument returned a year than its benchmark, over the same
 * days. This is the plain difference, not Jensen's alpha: that also needs a beta
 * and a risk-free rate.
 */
export function calculateExcessReturns(history: PriceHistory | MetricGap, benchmark: readonly PricePoint[] | MetricGap): Metric[] {
  return ([1, 3] as const).map((years): Metric => {
    const type = `excess_return_${years}y` as const;
    if (isGap(benchmark)) return { type, gap: benchmark };
    const period = findPeriod(history, years);
    if (isGap(period)) return { type, gap: period };
    const { opening, closing } = period;
    const [before, after] = [priceOn(benchmark, opening.date), priceOn(benchmark, closing.date)];
    if (before === undefined) return { type, gap: benchmark[0] ? { code: "short_history", neededFrom: opening.date, firstPriceOn: benchmark[0].date } : { code: "no_price" } };
    if (daysBetween(before.date, opening.date) > TOLERANCE_DAYS || daysBetween(after!.date, closing.date) > TOLERANCE_DAYS) return { type, gap: { code: "sparse_prices", neededFrom: opening.date } };
    const compared = growth(before, after!) ** (DAYS_PER_YEAR / daysBetween(opening.date, closing.date)) - 1;
    return { type, value: formatMetricValue((annualReturn(opening, closing) - compared) * 100), from: opening.date, asOf: closing.date, basedOn: "prices", inputs: [inputsOf([opening, closing]), inputsOf([before, after!])] };
  });
}
