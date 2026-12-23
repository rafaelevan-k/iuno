import { formatDecimal, parseDecimal } from "../decimal/index.js";

const PERCENT_FRACTION_DIGITS = 2;
const WHOLE_BPS = 10_000n;

/**
 * The share in percent when it is above the limit, and null while it is not. It
 * is rounded up, so it never reads like the limit itself. A limit of 100% is none.
 */
export function shareAboveLimit(valueMinor: bigint, wholeMinor: bigint, limit: string): string | null {
  const limitBps = parseDecimal(limit, PERCENT_FRACTION_DIGITS);
  if (limitBps >= WHOLE_BPS || valueMinor * WHOLE_BPS <= limitBps * wholeMinor) return null;
  return formatDecimal((valueMinor * WHOLE_BPS + wholeMinor - 1n) / wholeMinor, PERCENT_FRACTION_DIGITS);
}
