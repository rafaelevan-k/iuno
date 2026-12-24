import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS, QUANTITY_FRACTION_DIGITS, UNIT_PRICE_FRACTION_DIGITS } from "@iuno/domain/portfolio";

export const moneyToMinor = (value: string) => parseDecimal(value, MONEY_FRACTION_DIGITS);
export const moneyFromMinor = (value: bigint) => formatDecimal(value, MONEY_FRACTION_DIGITS);
export const quantityToMicros = (value: string) => parseDecimal(value, QUANTITY_FRACTION_DIGITS);
export const quantityFromMicros = (value: bigint) => formatDecimal(value, QUANTITY_FRACTION_DIGITS);
export const parseUnitPrice = (value: string) => parseDecimal(value, UNIT_PRICE_FRACTION_DIGITS);
export const formatUnitPrice = (value: bigint) => formatDecimal(value, UNIT_PRICE_FRACTION_DIGITS);

/** `part` of `whole` with this many decimals, half rounded away from zero; 0 when there is no whole. */
export function formatShare(part: bigint, whole: bigint, fractionDigits: number): string {
  if (whole <= 0n) return "0";
  const scaled = (part < 0n ? -part : part) * 10n ** BigInt(fractionDigits);
  const rounded = scaled / whole + ((scaled % whole) * 2n >= whole ? 1n : 0n);
  return formatDecimal(part < 0n ? -rounded : rounded, fractionDigits);
}

/** Facts and scores are stored with more decimals than they have. */
const FACT_FRACTION_DIGITS = 12;
export const canonicalFact = (value: string) => formatDecimal(parseDecimal(value, FACT_FRACTION_DIGITS), FACT_FRACTION_DIGITS);
