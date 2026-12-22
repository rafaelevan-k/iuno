import type { FinancialBaseline, Instrument } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";

const minor = (amount: string) => parseDecimal(amount, MONEY_FRACTION_DIGITS);

/** How much more one purchase costs than the monthly budget. Null when it fits, or when either is unknown. */
export function budgetGap({ minimumPurchase }: Pick<Instrument, "minimumPurchase">, baseline: Pick<FinancialBaseline, "investableBudget"> | null | undefined): string | null {
  if (minimumPurchase === null || !baseline) return null;
  const gap = minor(minimumPurchase) - minor(baseline.investableBudget);
  return gap > BigInt(0) ? formatDecimal(gap, MONEY_FRACTION_DIGITS) : null;
}
