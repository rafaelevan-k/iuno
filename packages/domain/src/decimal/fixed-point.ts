const DECIMAL_PATTERN = /^(-?)(\d+)(?:\.(\d+))?$/;

function assertFractionDigits(fractionDigits: number): void {
  if (!Number.isSafeInteger(fractionDigits) || fractionDigits < 0) {
    throw new RangeError("fractionDigits must be a non-negative safe integer");
  }
}

/**
 * Converts a plain decimal string to a fixed-point integer without rounding.
 *
 * PostgreSQL pads NUMERIC values to the column scale ("1.50000000"), so extra
 * trailing zeros are accepted. Any other digit beyond `fractionDigits` would
 * silently change the value and is rejected.
 */
export function parseDecimal(value: string, fractionDigits: number): bigint {
  assertFractionDigits(fractionDigits);
  const match = DECIMAL_PATTERN.exec(value);
  if (match === null) {
    throw new RangeError("value must be a plain decimal string");
  }

  const [, sign = "", whole = "0", fraction = ""] = match;
  if (/[1-9]/.test(fraction.slice(fractionDigits))) {
    throw new RangeError(
      `value has more than ${fractionDigits} significant fraction digits`,
    );
  }

  const magnitude = BigInt(
    whole + fraction.slice(0, fractionDigits).padEnd(fractionDigits, "0"),
  );
  return sign === "-" ? -magnitude : magnitude;
}

/** Formats a fixed-point integer as a decimal string without trailing zeros. */
export function formatDecimal(value: bigint, fractionDigits: number): string {
  assertFractionDigits(fractionDigits);
  const magnitude = value < 0n ? -value : value;
  const scale = 10n ** BigInt(fractionDigits);
  const fraction =
    fractionDigits === 0
      ? ""
      : (magnitude % scale)
          .toString()
          .padStart(fractionDigits, "0")
          .replace(/0+$/, "");

  return `${value < 0n ? "-" : ""}${magnitude / scale}${fraction === "" ? "" : `.${fraction}`}`;
}
