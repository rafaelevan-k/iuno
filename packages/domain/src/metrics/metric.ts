/** Names the rules in this folder; change it when the same input gives another result. */
export const METRIC_FORMULA_VERSION = "metrics-v1";

/** Every metric with the unit of its value. */
export const METRIC_UNITS = {
  return_1y: "percent_per_year",
  return_3y: "percent_per_year",
  return_5y: "percent_per_year",
  volatility_1y: "percent_per_year",
  volatility_3y: "percent_per_year",
  max_drawdown_1y: "percent",
  max_drawdown_3y: "percent",
  positive_months_3y: "percent",
  excess_return_1y: "percentage_points",
  excess_return_3y: "percentage_points",
  annual_cost: "percent_per_year",
  trading_cost: "percent",
  yield_to_maturity: "percent_per_year",
  current_yield: "percent_per_year",
  duration: "years",
  rate_rise_effect: "percent",
  price_to_earnings: "times",
  price_to_book: "times",
  return_on_equity: "percent",
  debt_to_equity: "times",
  daily_traded_value: "idr",
} as const;

export type MetricType = keyof typeof METRIC_UNITS;
export type MetricUnit = (typeof METRIC_UNITS)[MetricType];

export type MetricFact = "fees" | "annualPercent" | "benchmark" | "couponRate" | "couponsPerYear" | "maturityDate" | "faceValue";

/** Why there is no value. Never shown as 0. */
export type MetricGap =
  | { code: "no_price" }
  /** The first price is later than the metric needs. */
  | { code: "short_history"; neededFrom: string; firstPriceOn: string }
  /** There are prices that far back, but too few in between. */
  | { code: "sparse_prices"; neededFrom: string }
  | { code: "missing_facts"; facts: MetricFact[] }
  /** No instrument in the catalog has the name or the code of the benchmark. */
  | { code: "unknown_benchmark" }
  /** A fixed or minimum fee weighs more on a small order, so there is no single percentage. */
  | { code: "depends_on_amount" }
  | { code: "matured" }
  /** Iuno has no source for this kind of data. */
  | { code: "no_source" }
  /** The numbers contradict each other, such as a price far from anything the coupons are worth. */
  | { code: "not_calculable" };

export type MetricValue = {
  type: MetricType;
  /** At most four fraction digits. */
  value: string;
  /** First day that counts; null for something that holds on one day. */
  from: string | null;
  asOf: string;
  /** `prices` when the price of the day `asOf` counts, `facts` when only what somebody looked up does. */
  basedOn: "prices" | "facts";
  /** Everything the value follows from, so that the same inputs can be recognised. */
  inputs: readonly unknown[];
};

export type Metric = MetricValue | { type: MetricType; gap: MetricGap };

const VALUE_FRACTION_DIGITS = 4;

export function formatMetricValue(value: number): string {
  if (!Number.isFinite(value)) throw new RangeError("a metric must be a finite number");
  const text = value.toFixed(VALUE_FRACTION_DIGITS).replace(/\.?0+$/, "");
  return text === "-0" ? "0" : text;
}
