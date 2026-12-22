import { parseDecimal } from "../decimal/index.js";
import {
  assertNonNegative,
  assertPositive,
  roundDivide,
} from "../internal/assertions.js";
import { QUANTITY_SCALE } from "./cost-basis.js";

export const MONEY_FRACTION_DIGITS = 2;
export const QUANTITY_FRACTION_DIGITS = 6;
export const UNIT_PRICE_FRACTION_DIGITS = 8;

/**
 * Unit prices carry more precision than money: a fund NAV commonly has four
 * decimals. They are stored in millionths of a minor unit, which is 8 decimals
 * of the major unit for a currency with 2 decimals.
 */
export const UNIT_PRICE_SCALE = 1_000_000n;

const MINOR_DIVISOR = QUANTITY_SCALE * UNIT_PRICE_SCALE;

/** Values a holding in minor units, rounding half up only at the end. */
export function calculateUnitsValue(
  quantityMicros: bigint,
  unitPriceMicroMinor: bigint,
): bigint {
  return roundDivide(quantityMicros * unitPriceMicroMinor, MINOR_DIVISOR);
}

export type GrossAmountCheck = Readonly<{
  matches: boolean;
  expectedGrossMinor: bigint;
  toleranceMinor: bigint;
}>;

const fractionDigitsOf = (value: string) =>
  (value.split(".")[1] ?? "").replace(/0+$/, "").length;

/**
 * Digits to which a unit count or price is assumed to have been rounded.
 * Trailing zeros are not preserved by storage, so 2460.00 arrives as 2460 and
 * is read as two decimals. When both figures are whole, as with exchange lots,
 * they are treated as practically exact.
 */
function roundingDigits(value: string, bothWhole: boolean): number {
  return bothWhole ? 4 : Math.max(fractionDigitsOf(value), 2);
}

/**
 * Checks a recorded gross amount against units × unit price. Providers round
 * each of the three figures, so the allowed difference is the largest error
 * those roundings can produce, not a fixed amount.
 */
export function checkGrossAmount(input: {
  quantity: string;
  unitPrice: string;
  grossAmount: string;
}): GrossAmountCheck {
  const quantity = parseDecimal(input.quantity, QUANTITY_FRACTION_DIGITS);
  const unitPrice = parseDecimal(input.unitPrice, UNIT_PRICE_FRACTION_DIGITS);
  const gross = parseDecimal(input.grossAmount, MONEY_FRACTION_DIGITS);
  assertPositive(quantity, "quantity");
  assertNonNegative(unitPrice, "unitPrice");
  assertNonNegative(gross, "grossAmount");

  const bothWhole =
    fractionDigitsOf(input.quantity) === 0 &&
    fractionDigitsOf(input.unitPrice) === 0;
  const step = (value: string, maximum: number) =>
    10n ** BigInt(maximum - roundingDigits(value, bothWhole));
  // Settlements are often paid in whole currency units.
  const grossStep = fractionDigitsOf(input.grossAmount) === 0 ? 100n : 1n;

  const product = quantity * unitPrice;
  const difference = product - gross * MINOR_DIVISOR;
  // Each figure is at most half a rounding step away, hence the factor 2.
  const doubledTolerance =
    step(input.quantity, QUANTITY_FRACTION_DIGITS) * unitPrice +
    step(input.unitPrice, UNIT_PRICE_FRACTION_DIGITS) * quantity +
    grossStep * MINOR_DIVISOR;

  return {
    matches:
      2n * (difference < 0n ? -difference : difference) <= doubledTolerance,
    expectedGrossMinor: calculateUnitsValue(quantity, unitPrice),
    toleranceMinor: doubledTolerance / (2n * MINOR_DIVISOR),
  };
}
