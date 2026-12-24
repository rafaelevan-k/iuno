import type { RecommendedPurchase } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";

export const toMinor = (amount: string) => parseDecimal(amount, MONEY_FRACTION_DIGITS);
export const sum = (amounts: readonly string[]) => formatDecimal(amounts.reduce((total, amount) => total + toMinor(amount), BigInt(0)), MONEY_FRACTION_DIGITS);

/** What is proposed to buy, without fees and without what is kept apart for a rising price. */
export const proposedAmount = (purchases: readonly RecommendedPurchase[]) => sum(purchases.map(({ amount }) => amount));

/** An amount that is not filled in counts as nothing. */
export const subtract = (amount: string, other: string) => formatDecimal((amount === "" ? BigInt(0) : toMinor(amount)) - toMinor(other), MONEY_FRACTION_DIGITS);

/** How much went to each purchase, or null when only the total is known. */
export function amountOf(purchase: RecommendedPurchase, purchases: readonly RecommendedPurchase[], actualAmount: string | null): string | null {
  if (actualAmount === null) return null;
  if (purchases.length === 1) return actualAmount;
  return toMinor(actualAmount) === toMinor(proposedAmount(purchases)) ? purchase.amount : null;
}
