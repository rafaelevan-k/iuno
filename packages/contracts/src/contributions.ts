import { z } from "zod";

/** A calendar month in Jakarta, such as 2026-12. */
const MonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export const PortfolioContributionsSchema = z.strictObject({
  currency: z.string().regex(/^[A-Z]{3}$/),
  /** The oldest first, the current month last. A month without a deposit has "0". */
  months: z.array(z.strictObject({ month: MonthSchema, deposits: z.string() })).min(1),
  /** Month of the very first deposit. Null without one. */
  firstMonth: MonthSchema.nullable(),
  /** Months in a row with a deposit, up to this month, or up to the last one while this month has none yet. */
  streak: z.int().nonnegative(),
});
export type PortfolioContributions = z.infer<typeof PortfolioContributionsSchema>;
