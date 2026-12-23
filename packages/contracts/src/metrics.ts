import { z } from "zod";

import { AssetClassSchema } from "./schemas.js";

export const MetricTypeSchema = z.enum([
  "return_1y", "return_3y", "return_5y",
  "volatility_1y", "volatility_3y",
  "max_drawdown_1y", "max_drawdown_3y",
  "positive_months_3y",
  "excess_return_1y", "excess_return_3y",
  "annual_cost", "trading_cost",
  "yield_to_maturity", "current_yield", "duration", "rate_rise_effect",
  "price_to_earnings", "price_to_book", "return_on_equity", "debt_to_equity", "daily_traded_value",
]);
export type MetricType = z.infer<typeof MetricTypeSchema>;

export const MetricUnitSchema = z.enum(["percent", "percent_per_year", "percentage_points", "years", "times", "idr"]);
export type MetricUnit = z.infer<typeof MetricUnitSchema>;

export const MetricGapSchema = z.discriminatedUnion("code", [
  z.strictObject({ code: z.literal("no_price") }),
  /** The first price is later than the metric needs. */
  z.strictObject({ code: z.literal("short_history"), neededFrom: z.iso.date(), firstPriceOn: z.iso.date() }),
  /** There are prices that far back, but too few in between. */
  z.strictObject({ code: z.literal("sparse_prices"), neededFrom: z.iso.date() }),
  z.strictObject({
    code: z.literal("missing_facts"),
    facts: z.array(z.enum(["fees", "annualPercent", "benchmark", "couponRate", "couponsPerYear", "maturityDate", "faceValue"])).min(1),
  }),
  /** No instrument in the catalog has the name or the code of the benchmark. */
  z.strictObject({ code: z.literal("unknown_benchmark") }),
  /** A fixed or minimum fee weighs more on a small order, so there is no single percentage. */
  z.strictObject({ code: z.literal("depends_on_amount") }),
  z.strictObject({ code: z.literal("matured") }),
  /** Iuno has no source for this kind of data. */
  z.strictObject({ code: z.literal("no_source") }),
  /** The numbers contradict each other. */
  z.strictObject({ code: z.literal("not_calculable") }),
]);
export type MetricGap = z.infer<typeof MetricGapSchema>;

const described = { type: MetricTypeSchema, unit: MetricUnitSchema };

export const InstrumentMetricSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("available"),
    ...described,
    value: z.string().regex(/^-?\d+(\.\d{1,4})?$/),
    /** First day that counts; null for something that holds on one day. */
    from: z.iso.date().nullable(),
    asOf: z.iso.date(),
    /** Refers to exactly this value for good: a stored fact never changes. */
    factId: z.uuid(),
  }),
  z.strictObject({ status: z.literal("unavailable"), ...described, reason: MetricGapSchema }),
]);
export type InstrumentMetric = z.infer<typeof InstrumentMetricSchema>;

export const InstrumentMetricsSchema = z.strictObject({
  instrumentId: z.uuid(),
  assetClass: AssetClassSchema,
  formulaVersion: z.string(),
  /** Every metric that suits the asset class, also those without a value. */
  metrics: z.array(InstrumentMetricSchema),
});
export type InstrumentMetrics = z.infer<typeof InstrumentMetricsSchema>;
