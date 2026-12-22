export function assertNonEmpty(value: string, field: string): void {
  if (value.trim().length === 0) {
    throw new RangeError(`${field} must not be empty`);
  }
}

export function assertNonNegative(value: bigint, field: string): void {
  if (value < 0n) {
    throw new RangeError(`${field} must be non-negative`);
  }
}

export function assertPositive(value: bigint, field: string): void {
  if (value <= 0n) {
    throw new RangeError(`${field} must be positive`);
  }
}

export function assertPositiveFinite(value: number, field: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${field} must be a positive finite number`);
  }
}

export function parseInstant(value: string | Date, field: string): number {
  const timestamp = value instanceof Date ? value.getTime() : Date.parse(value);

  if (!Number.isFinite(timestamp)) {
    throw new RangeError(`${field} must be a valid timestamp`);
  }

  if (typeof value === "string" && !/(?:Z|[+-]\d{2}:\d{2})$/u.test(value)) {
    throw new RangeError(`${field} must include an explicit UTC offset`);
  }

  return timestamp;
}

export function roundDivide(numerator: bigint, denominator: bigint): bigint {
  assertNonNegative(numerator, "numerator");
  assertPositive(denominator, "denominator");
  return (numerator + denominator / 2n) / denominator;
}
