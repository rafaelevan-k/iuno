import type { FinancialBaseline, Instrument } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";

type Purchase = Pick<Instrument, "minimumPurchase">;
type Budget = Pick<FinancialBaseline, "investableBudget"> | null | undefined;

const minor = (amount: string) => parseDecimal(amount, MONEY_FRACTION_DIGITS);

/** Whether the monthly budget covers one purchase, and by how much. Null when either is unknown. */
export function compareWithBudget({ minimumPurchase }: Purchase, baseline: Budget): { fits: boolean; difference: string } | null {
  if (minimumPurchase === null || !baseline) return null;
  const left = minor(baseline.investableBudget) - minor(minimumPurchase);
  const fits = left >= BigInt(0);
  return { fits, difference: formatDecimal(fits ? left : -left, MONEY_FRACTION_DIGITS) };
}

/** How much more one purchase costs than the monthly budget. Null when it fits, or when either is unknown. */
export function budgetGap(instrument: Purchase, baseline: Budget): string | null {
  const comparison = compareWithBudget(instrument, baseline);
  return comparison === null || comparison.fits ? null : comparison.difference;
}
