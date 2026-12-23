import { z } from "zod";

export const PerformancePeriodSchema = z.enum(["1m", "3m", "6m", "1y", "all"]);
export type PerformancePeriod = z.infer<typeof PerformancePeriodSchema>;

export const PortfolioPerformanceQuerySchema = z.strictObject({ period: PerformancePeriodSchema.default("all") });
export type PortfolioPerformanceQuery = z.infer<typeof PortfolioPerformanceQuerySchema>;

/**
 * Whether holdings had a price that was recorded and not out of date. What was
 * last paid does not count as one. A day with only cash is complete.
 */
export const PriceCoverageSchema = z.enum(["complete", "partial", "none"]);
export type PriceCoverage = z.infer<typeof PriceCoverageSchema>;

/** At most four decimals. */
const percent = z.string();

export const PortfolioPerformanceSchema = z.strictObject({
  currency: z.string().regex(/^[A-Z]{3}$/),
  period: PerformancePeriodSchema,
  /** End of the day that everything is compared with, or the first day of the portfolio. Null while nothing is recorded. */
  from: z.iso.date().nullable(),
  /** Today in Jakarta, valued at this moment. */
  to: z.iso.date(),
  /** Long periods have one point a week, with the figures still calculated from every day. */
  interval: z.enum(["day", "week"]),
  points: z.array(z.strictObject({
    date: z.iso.date(),
    value: z.string(),
    /** Deposits minus withdrawals since the first transaction. */
    netDeposits: z.string(),
    /** Of every day since the previous point. */
    priceCoverage: PriceCoverageSchema,
  })),
  openingValue: z.string(),
  closingValue: z.string(),
  /** Deposits minus withdrawals of the period. */
  netDeposits: z.string(),
  /** Change in value that is not from deposits or withdrawals. */
  gain: z.string(),
  /** Time-weighted, so deposits do not count as a return. Null without money in the period. */
  returnPercent: percent.nullable(),
  /** Null for less than a year with money in the portfolio, because such a figure would mislead. */
  annualizedReturnPercent: percent.nullable(),
  /** How far a weekday usually is from the average. Null with fewer than 20 weekdays. */
  dailyVolatilityPercent: percent.nullable(),
  /** Null for less than a year. */
  annualizedVolatilityPercent: percent.nullable(),
  /** Largest fall from a peak, without deposits and withdrawals. */
  maxDrawdown: z.strictObject({ percent, peakDate: z.iso.date(), troughDate: z.iso.date() }).nullable(),
  priceCoverage: z.strictObject({
    status: PriceCoverageSchema,
    completeDays: z.int().nonnegative(),
    totalDays: z.int().nonnegative(),
    /** What lacked a current price, the most days first. */
    incomplete: z.array(z.strictObject({ instrumentId: z.uuid(), name: z.string(), days: z.int().positive() })),
  }),
  /**
   * What is in `closingValue` although no deposit was recorded for it. Money
   * that was spent without one counts as deposited on the day it was needed.
   */
  assumedDeposits: z.string(),
});
export type PortfolioPerformance = z.infer<typeof PortfolioPerformanceSchema>;
