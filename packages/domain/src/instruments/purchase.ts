import { parseDecimal } from "../decimal/index.js";
import { assertNonNegative, assertPositive } from "../internal/assertions.js";
import { QUANTITY_SCALE } from "../portfolio/cost-basis.js";
import { MONEY_FRACTION_DIGITS, QUANTITY_FRACTION_DIGITS, UNIT_PRICE_FRACTION_DIGITS, UNIT_PRICE_SCALE } from "../portfolio/unit-price.js";
import type { InstrumentClass } from "./metadata.js";

/** What one order costs: a share of its amount plus a fixed part, but never less than `minimum`. */
export type OrderFee = Readonly<{ percent: string; fixed: string; minimum: string }>;

const FEE_PERCENT_FRACTION_DIGITS = 4;
const FEE_PERCENT_WHOLE = 100n * 10n ** BigInt(FEE_PERCENT_FRACTION_DIGITS);

const divideUp = (numerator: bigint, denominator: bigint) => (numerator + denominator - 1n) / denominator;
const larger = (left: bigint, right: bigint) => left > right ? left : right;

/** Rounded up, so a plan never turns out more expensive than it said. */
export function calculateOrderFee(fee: OrderFee, grossMinor: bigint): bigint {
  assertNonNegative(grossMinor, "grossMinor");
  const share = divideUp(grossMinor * parseDecimal(fee.percent, FEE_PERCENT_FRACTION_DIGITS), FEE_PERCENT_WHOLE);
  return larger(share + parseDecimal(fee.fixed, MONEY_FRACTION_DIGITS), parseDecimal(fee.minimum, MONEY_FRACTION_DIGITS));
}

export type PurchaseTerms = Readonly<{
  assetClass: InstrumentClass;
  minimumOrder: string;
  lotSize: string;
  /** Principal of one unit; only a bond has one. */
  faceValue: string | null;
  buyFee: OrderFee;
}>;

export type SmallestPurchase = Readonly<{ grossMinor: bigint; feeMinor: bigint; totalMinor: bigint }>;

/**
 * The least money that one purchase takes at this price. A fund is bought for
 * an amount; anything else in whole lots. The minimum of a bond counts its
 * principal, because that is how bonds are offered.
 */
export function calculateSmallestPurchase(terms: PurchaseTerms, unitPrice: string): SmallestPurchase {
  const minimumMinor = parseDecimal(terms.minimumOrder, MONEY_FRACTION_DIGITS);
  const lotMicros = parseDecimal(terms.lotSize, QUANTITY_FRACTION_DIGITS);
  const price = parseDecimal(unitPrice, UNIT_PRICE_FRACTION_DIGITS);
  assertNonNegative(minimumMinor, "minimumOrder");
  assertPositive(lotMicros, "lotSize");
  assertPositive(price, "unitPrice");

  const costOf = (lots: bigint, pricePerUnit: bigint) => divideUp(lots * lotMicros * pricePerUnit, QUANTITY_SCALE * UNIT_PRICE_SCALE);
  const isBond = terms.assetClass === "government_bond" || terms.assetClass === "corporate_bond";
  const countedAt = isBond && terms.faceValue !== null ? parseDecimal(terms.faceValue, UNIT_PRICE_FRACTION_DIGITS) : price;
  assertPositive(countedAt, "faceValue");

  const grossMinor = terms.assetClass.endsWith("_fund")
    ? larger(minimumMinor, costOf(1n, price))
    : costOf(larger(1n, divideUp(minimumMinor * QUANTITY_SCALE * UNIT_PRICE_SCALE, lotMicros * countedAt)), price);
  const feeMinor = calculateOrderFee(terms.buyFee, grossMinor);
  return { grossMinor, feeMinor, totalMinor: grossMinor + feeMinor };
}
