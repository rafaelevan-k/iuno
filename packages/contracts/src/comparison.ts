import { z } from "zod";

import { InstrumentSchema } from "./instruments.js";
import { InstrumentMetricSchema } from "./metrics.js";

export const MINIMUM_COMPARED = 2;
export const MAXIMUM_COMPARED = 4;

/** `ids=a,b`, so that the address stays short enough to share. */
export const InstrumentComparisonQuerySchema = z.strictObject({
  ids: z.string().max(200)
    .transform((ids) => ids.toLowerCase().split(","))
    .pipe(z.array(z.uuid()).min(MINIMUM_COMPARED).max(MAXIMUM_COMPARED).refine((ids) => new Set(ids).size === ids.length, "Each instrument can be compared once")),
});
export type InstrumentComparisonQuery = z.infer<typeof InstrumentComparisonQuerySchema>;

const instrumentIds = z.array(z.uuid()).min(1);

export const ComparisonIssueSchema = z.discriminatedUnion("code", [
  /** Their numbers mean different things, so nothing is compared. */
  z.strictObject({ code: z.literal("asset_class") }),
  /** These IDs are not in the catalog. */
  z.strictObject({ code: z.literal("not_found"), instrumentIds }),
  /** Two of the IDs stand for one instrument, because one was merged into the other. */
  z.strictObject({ code: z.literal("merged"), instrumentIds }),
  z.strictObject({ code: z.literal("category") }),
  z.strictObject({ code: z.literal("benchmark") }),
  /** One is for a much longer time than another. For a bond this is the time to maturity. */
  z.strictObject({ code: z.literal("horizon"), shortestMonths: z.int().nonnegative(), longestMonths: z.int().positive() }),
  /** Whether these suit the others cannot be checked. */
  z.strictObject({ code: z.literal("unknown"), fact: z.enum(["category", "benchmark", "horizonMonthsMinimum", "maturityDate"]), instrumentIds }),
  /** The prices of these stop before those of the others, and so does the comparison. */
  z.strictObject({ code: z.literal("price_dates"), instrumentIds }),
]);
export type ComparisonIssue = z.infer<typeof ComparisonIssueSchema>;

export const InstrumentComparisonSchema = z.strictObject({
  /** When this is false there are no metrics, and `issues` or the number of instruments says why. */
  comparable: z.boolean(),
  issues: z.array(ComparisonIssueSchema),
  /** Every period ends on this day; null without any price. */
  pricesThrough: z.iso.date().nullable(),
  formulaVersion: z.string(),
  /** In the order in which they were asked for. The order says nothing about which is better. */
  instruments: z.array(z.strictObject({ instrument: InstrumentSchema, metrics: z.array(InstrumentMetricSchema) })).max(MAXIMUM_COMPARED),
});
export type InstrumentComparison = z.infer<typeof InstrumentComparisonSchema>;
