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

/** Reads the fee once, for whoever needs it for many amounts. */
export function createFeeCalculator(fee: OrderFee): (grossMinor: bigint) => bigint {
  const percent = parseDecimal(fee.percent, FEE_PERCENT_FRACTION_DIGITS);
  const fixed = parseDecimal(fee.fixed, MONEY_FRACTION_DIGITS);
  const minimum = parseDecimal(fee.minimum, MONEY_FRACTION_DIGITS);
  return (grossMinor) => {
    assertNonNegative(grossMinor, "grossMinor");
    return larger(divideUp(grossMinor * percent, FEE_PERCENT_WHOLE) + fixed, minimum);
  };
}

/** Rounded up, so a plan never turns out more expensive than it said. */
export const calculateOrderFee = (fee: OrderFee, grossMinor: bigint): bigint => createFeeCalculator(fee)(grossMinor);

export type PurchaseTerms = Readonly<{
  assetClass: InstrumentClass;
  minimumOrder: string;
  lotSize: string;
  /** Principal of one unit; only a bond has one. */
  faceValue: string | null;
  buyFee: OrderFee;
}>;

export type SmallestPurchase = Readonly<{ grossMinor: bigint; feeMinor: bigint; totalMinor: bigint }>;

/** A fund is bought for an amount; anything else in whole lots. */
export const isBoughtByAmount = (assetClass: InstrumentClass) => assetClass.endsWith("_fund");

/** What a number of lots costs at a price in millionths of a minor unit, rounded up. */
export const calculateLotsValue = (lots: bigint, lotMicros: bigint, unitPriceMicroMinor: bigint) =>
  divideUp(lots * lotMicros * unitPriceMicroMinor, QUANTITY_SCALE * UNIT_PRICE_SCALE);

/**
 * The fewest lots that reach the minimum purchase. The minimum of a bond counts
 * its principal, because that is how bonds are offered.
 */
export function countSmallestLots(terms: PurchaseTerms, unitPrice: string): bigint {
  const minimumMinor = parseDecimal(terms.minimumOrder, MONEY_FRACTION_DIGITS);
  const lotMicros = parseDecimal(terms.lotSize, QUANTITY_FRACTION_DIGITS);
  const price = parseDecimal(unitPrice, UNIT_PRICE_FRACTION_DIGITS);
  assertNonNegative(minimumMinor, "minimumOrder");
  assertPositive(lotMicros, "lotSize");
  assertPositive(price, "unitPrice");

  const isBond = terms.assetClass === "government_bond" || terms.assetClass === "corporate_bond";
  const countedAt = isBond && terms.faceValue !== null ? parseDecimal(terms.faceValue, UNIT_PRICE_FRACTION_DIGITS) : price;
  assertPositive(countedAt, "faceValue");
  return larger(1n, divideUp(minimumMinor * QUANTITY_SCALE * UNIT_PRICE_SCALE, lotMicros * countedAt));
}

/** The least money that one purchase takes at this price. */
export function calculateSmallestPurchase(terms: PurchaseTerms, unitPrice: string): SmallestPurchase {
  const lots = countSmallestLots(terms, unitPrice);
  const lotMicros = parseDecimal(terms.lotSize, QUANTITY_FRACTION_DIGITS);
  const price = parseDecimal(unitPrice, UNIT_PRICE_FRACTION_DIGITS);
  const grossMinor = isBoughtByAmount(terms.assetClass)
    ? larger(parseDecimal(terms.minimumOrder, MONEY_FRACTION_DIGITS), calculateLotsValue(1n, lotMicros, price))
    : calculateLotsValue(lots, lotMicros, price);
  const feeMinor = calculateOrderFee(terms.buyFee, grossMinor);
  return { grossMinor, feeMinor, totalMinor: grossMinor + feeMinor };
}
