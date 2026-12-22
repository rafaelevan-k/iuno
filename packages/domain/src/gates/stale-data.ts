import { parseInstant } from "../internal/assertions.js";

export type FreshnessGateReason =
  | "snapshot_is_fresh"
  | "snapshot_is_stale"
  | "snapshot_is_from_future";

export type FreshnessGateResult = Readonly<{
  status: "fresh" | "stale" | "invalid";
  allowUse: boolean;
  ageMs: number;
  maxAgeMs: number;
  reason: FreshnessGateReason;
}>;

export type FreshnessGateInput = Readonly<{
  asOf: string | Date;
  evaluatedAt: string | Date;
  maxAgeMs: number;
  futureToleranceMs?: number;
}>;

function assertNonNegativeSafeInteger(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${field} must be a non-negative safe integer`);
  }
}

export function evaluateFreshnessGate(
  input: FreshnessGateInput,
): FreshnessGateResult {
  assertNonNegativeSafeInteger(input.maxAgeMs, "maxAgeMs");
  const futureToleranceMs = input.futureToleranceMs ?? 0;
  assertNonNegativeSafeInteger(futureToleranceMs, "futureToleranceMs");

  const asOf = parseInstant(input.asOf, "asOf");
  const evaluatedAt = parseInstant(input.evaluatedAt, "evaluatedAt");
  const ageMs = evaluatedAt - asOf;

  if (ageMs < -futureToleranceMs) {
    return {
      status: "invalid",
      allowUse: false,
      ageMs,
      maxAgeMs: input.maxAgeMs,
      reason: "snapshot_is_from_future",
    };
  }

  if (ageMs > input.maxAgeMs) {
    return {
      status: "stale",
      allowUse: false,
      ageMs,
      maxAgeMs: input.maxAgeMs,
      reason: "snapshot_is_stale",
    };
  }

  return {
    status: "fresh",
    allowUse: true,
    ageMs: Math.max(0, ageMs),
    maxAgeMs: input.maxAgeMs,
    reason: "snapshot_is_fresh",
  };
}
