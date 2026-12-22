import { formatDecimal, parseDecimal } from "../decimal/index.js";
import { assertNonNegative, roundDivide } from "../internal/assertions.js";
import {
  calculateUnitsValue,
  MONEY_FRACTION_DIGITS,
  QUANTITY_FRACTION_DIGITS,
  UNIT_PRICE_FRACTION_DIGITS,
} from "./unit-price.js";

/** Units × unit price = gross amount, as decimal strings. */
export type TradeFigures = Readonly<{
  quantity: string;
  unitPrice: string;
  grossAmount: string;
}>;

// 10^(6 + 8 - 2): units × price has that many more decimals than money.
const PRODUCT_SCALE =
  10n **
  BigInt(
    QUANTITY_FRACTION_DIGITS +
      UNIT_PRICE_FRACTION_DIGITS -
      MONEY_FRACTION_DIGITS,
  );

/** How precisely a figure that nobody recorded is worth calculating: funds publish four decimals. */
export const calculatedFigureDigits = (isFund: boolean) =>
  isFund
    ? { quantity: 4, unitPrice: 4 }
    : {
        quantity: QUANTITY_FRACTION_DIGITS,
        unitPrice: UNIT_PRICE_FRACTION_DIGITS,
      };

/** Divides, rounding half up to `fractionDigits` of a result with `scale` decimals. */
function divideTo(
  numerator: bigint,
  denominator: bigint,
  scale: number,
  fractionDigits: number,
) {
  const step = 10n ** BigInt(scale - Math.min(fractionDigits, scale));
  return formatDecimal(
    roundDivide(numerator, denominator * step) * step,
    scale,
  );
}

/**
 * Works out one of the three figures from the other two. Null when there is no
 * usable answer: nothing to divide by, or a result that rounds to zero.
 */
export function calculateTradeFigure(
  missing: keyof TradeFigures,
  known: TradeFigures,
  fractionDigits: Readonly<{ quantity: number; unitPrice: number }>,
): string | null {
  const read = (name: keyof TradeFigures, digits: number) => {
    const value = name === missing ? 0n : parseDecimal(known[name], digits);
    assertNonNegative(value, name);
    return value;
  };
  const quantity = read("quantity", QUANTITY_FRACTION_DIGITS);
  const unitPrice = read("unitPrice", UNIT_PRICE_FRACTION_DIGITS);
  const gross = read("grossAmount", MONEY_FRACTION_DIGITS) * PRODUCT_SCALE;

  let result: string;
  if (missing === "grossAmount") {
    result = formatDecimal(
      calculateUnitsValue(quantity, unitPrice),
      MONEY_FRACTION_DIGITS,
    );
  } else if (missing === "quantity") {
    if (unitPrice === 0n) return null;
    result = divideTo(
      gross,
      unitPrice,
      QUANTITY_FRACTION_DIGITS,
      fractionDigits.quantity,
    );
  } else {
    if (quantity === 0n) return null;
    result = divideTo(
      gross,
      quantity,
      UNIT_PRICE_FRACTION_DIGITS,
      fractionDigits.unitPrice,
    );
  }
  return result === "0" ? null : result;
}
