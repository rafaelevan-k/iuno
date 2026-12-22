import { assertNonNegative } from "../internal/assertions.js";

export type LedgerEntryType =
  | "buy" | "subscription" | "sell" | "redemption"
  | "dividend" | "coupon"
  | "fee" | "tax"
  | "cash_deposit" | "cash_withdrawal";

export type IncomeAndCosts = {
  /** Before fees and taxes. */
  dividendsMinor: bigint;
  couponsMinor: bigint;
  feesMinor: bigint;
  taxesMinor: bigint;
};

/**
 * Adds up what an entry earned and cost, exactly as it changed the cash. The
 * amount of a separate fee or tax is its gross amount, and a deposit or
 * withdrawal only moves money.
 */
export function calculateIncomeAndCosts(entries: Iterable<{
  type: LedgerEntryType;
  grossMinor: bigint;
  feeMinor: bigint;
  taxMinor: bigint;
}>): IncomeAndCosts {
  const total: IncomeAndCosts = { dividendsMinor: 0n, couponsMinor: 0n, feesMinor: 0n, taxesMinor: 0n };
  for (const { type, grossMinor, feeMinor, taxMinor } of entries) {
    assertNonNegative(grossMinor, "grossMinor");
    assertNonNegative(feeMinor, "feeMinor");
    assertNonNegative(taxMinor, "taxMinor");
    switch (type) {
      case "cash_deposit":
      case "cash_withdrawal":
        continue;
      case "fee":
        total.feesMinor += grossMinor;
        continue;
      case "tax":
        total.taxesMinor += grossMinor;
        continue;
      case "dividend":
        total.dividendsMinor += grossMinor;
        break;
      case "coupon":
        total.couponsMinor += grossMinor;
        break;
    }
    total.feesMinor += feeMinor;
    total.taxesMinor += taxMinor;
  }
  return total;
}
