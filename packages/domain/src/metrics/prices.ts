import { addDays, addMonths, daysBetween } from "../internal/calendar.js";
import { formatMetricValue, type Metric, type MetricGap, type MetricType } from "./metric.js";

/** The price of one day, in the units of today: prices from before a split must be adjusted. */
export type PricePoint = Readonly<{ date: string; unitPrice: bigint }>;

const DAYS_PER_YEAR = 365.2425;
const WEEKS_PER_YEAR = 52;
/** Holidays can take a week and a half; anything longer makes the first day of a period a guess. */
const OPENING_TOLERANCE_DAYS = 10;
/** Weeks around public holidays have no price. More gaps than that hide the ups and downs. */
const MINIMUM_WEEKS_WITH_PRICE = 0.9;
const MONTHS_FOR_CONSISTENCY = 36;

type Period = { opening: PricePoint; closing: PricePoint; /** From `opening` to `closing`, both included. */ points: readonly PricePoint[] };

const isGap = (found: object): found is MetricGap => "code" in found;
const growth = (from: PricePoint, to: PricePoint) => Number(to.unitPrice) / Number(from.unitPrice);
const inputsOf = (points: readonly PricePoint[]) => points.map(({ date, unitPrice }) => [date, String(unitPrice)]);

/** The last price on or before the day. */
function priceOn(points: readonly PricePoint[], date: string): PricePoint | undefined {
  let [low, high] = [0, points.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (points[middle]!.date <= date) low = middle + 1;
    else high = middle;
  }
  return points[low - 1];
}

/** The last `years` until the latest price. */
function findPeriod(points: readonly PricePoint[], years: number): Period | MetricGap {
  const [first, closing] = [points[0], points.at(-1)];
  if (first === undefined || closing === undefined) return { code: "no_price" };
  const start = addMonths(closing.date, -12 * years);
  const opening = priceOn(points, start);
  if (opening === undefined) return { code: "short_history", neededFrom: start, firstPriceOn: first.date };
  if (daysBetween(opening.date, start) > OPENING_TOLERANCE_DAYS) return { code: "sparse_prices", neededFrom: start };
  return { opening, closing, points: points.filter(({ date }) => date >= opening.date) };
}

const annualReturn = (opening: PricePoint, closing: PricePoint) =>
  growth(opening, closing) ** (DAYS_PER_YEAR / daysBetween(opening.date, closing.date)) - 1;

/** The price at the end of each week, oldest first. A week without a price keeps the one before it. */
function weeklyPrices({ closing, points }: Period, years: number): PricePoint[] | null {
  const weeks: PricePoint[] = [];
  let withPrice = 0;
  for (let back = years * WEEKS_PER_YEAR; back >= 0; back -= 1) {
    const end = addDays(closing.date, -7 * back);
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

function measure(type: MetricType, period: Period | MetricGap, calculate: (period: Period) => number | MetricGap): Metric {
  const result = isGap(period) ? period : calculate(period);
  if (typeof result !== "number") return { type, gap: result };
  const { opening, closing, points } = period as Period;
  return { type, value: formatMetricValue(result * 100), from: opening.date, asOf: closing.date, basedOn: "prices", inputs: inputsOf(points) };
}

/** Return, spread, and deepest fall over periods that end at the latest price. Dividends are not in the price, so they are not counted. */
export function calculatePriceMetrics(points: readonly PricePoint[]): Metric[] {
  const periods = new Map([1, 3, 5].map((years) => [years, findPeriod(points, years)] as const));
  const metrics: Metric[] = [];
  for (const years of [1, 3, 5] as const) {
    const period = periods.get(years)!;
    // Only the first and the last price matter for a return.
    metrics.push(measure(`return_${years}y`, isGap(period) ? period : { ...period, points: [period.opening, period.closing] }, ({ opening, closing }) => annualReturn(opening, closing)));
  }
  for (const years of [1, 3] as const) {
    const period = periods.get(years)!;
    const weeks = isGap(period) ? null : weeklyPrices(period, years);
    const sparse: MetricGap | null = weeks === null && !isGap(period) ? { code: "sparse_prices", neededFrom: period.opening.date } : null;
    metrics.push(measure(`volatility_${years}y`, period, () => sparse ?? annualVolatility(weeks!)));
    metrics.push(measure(`max_drawdown_${years}y`, period, () => sparse ?? maxDrawdown((period as Period).points)));
  }
  return metrics;
}

/** The share of the last 36 full months in which the price went up. */
export function calculatePositiveMonths(points: readonly PricePoint[]): Metric {
  const type = "positive_months_3y";
  const [first, last] = [points[0], points.at(-1)];
  if (first === undefined || last === undefined) return { type, gap: { code: "no_price" } };
  // The month of the latest price may not be over yet.
  const currentMonth = `${last.date.slice(0, 7)}-01`;
  const neededFrom = addMonths(currentMonth, -MONTHS_FOR_CONSISTENCY - 1);
  const closings: PricePoint[] = [];
  for (let back = MONTHS_FOR_CONSISTENCY; back >= 0; back -= 1) {
    const closing = priceOn(points, addDays(addMonths(currentMonth, -back), -1));
    const month = addMonths(currentMonth, -back - 1);
    if (closing === undefined) return { type, gap: { code: "short_history", neededFrom, firstPriceOn: first.date } };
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
export function calculateExcessReturns(points: readonly PricePoint[], benchmark: readonly PricePoint[] | MetricGap): Metric[] {
  return ([1, 3] as const).map((years): Metric => {
    const type = `excess_return_${years}y` as const;
    if (isGap(benchmark)) return { type, gap: benchmark };
    const period = findPeriod(points, years);
    if (isGap(period)) return { type, gap: period };
    const { opening, closing } = period;
    const [before, after] = [priceOn(benchmark, opening.date), priceOn(benchmark, closing.date)];
    if (before === undefined) return { type, gap: benchmark[0] ? { code: "short_history", neededFrom: opening.date, firstPriceOn: benchmark[0].date } : { code: "no_price" } };
    if (daysBetween(before.date, opening.date) > OPENING_TOLERANCE_DAYS || daysBetween(after!.date, closing.date) > OPENING_TOLERANCE_DAYS) return { type, gap: { code: "sparse_prices", neededFrom: opening.date } };
    const compared = growth(before, after!) ** (DAYS_PER_YEAR / daysBetween(opening.date, closing.date)) - 1;
    return { type, value: formatMetricValue((annualReturn(opening, closing) - compared) * 100), from: opening.date, asOf: closing.date, basedOn: "prices", inputs: [inputsOf([opening, closing]), inputsOf([before, after!])] };
  });
}
