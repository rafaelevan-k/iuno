import { assertNonNegative } from "../internal/assertions.js";

export type CashGateReason =
  | "emergency_fund_below_target"
  | "no_investable_cash";

export type CashGateInput = Readonly<{
  periodBudgetMinor: bigint;
  confirmedFreeCashMinor: bigint;
  committedPurchasesMinor: bigint;
  requiredCashBufferMinor: bigint;
  emergencyFundCurrentMinor: bigint;
  emergencyFundTargetMinor: bigint;
}>;

export type CashGateResult = Readonly<{
  eligible: boolean;
  baseCashMinor: bigint;
  investableCashMinor: bigint;
  emergencyFundGapMinor: bigint;
  reasons: readonly CashGateReason[];
}>;

function nonNegativeDifference(left: bigint, right: bigint): bigint {
  return left > right ? left - right : 0n;
}

export function evaluateCashBufferGate(input: CashGateInput): CashGateResult {
  for (const [field, value] of Object.entries(input)) {
    assertNonNegative(value, field);
  }

  const baseCashMinor =
    input.periodBudgetMinor < input.confirmedFreeCashMinor
      ? input.periodBudgetMinor
      : input.confirmedFreeCashMinor;
  const requiredReserves =
    input.committedPurchasesMinor + input.requiredCashBufferMinor;
  const availableAfterReserves = nonNegativeDifference(
    baseCashMinor,
    requiredReserves,
  );
  const emergencyFundGapMinor = nonNegativeDifference(
    input.emergencyFundTargetMinor,
    input.emergencyFundCurrentMinor,
  );
  const reasons: CashGateReason[] = [];

  if (emergencyFundGapMinor > 0n) {
    reasons.push("emergency_fund_below_target");
  }
  if (availableAfterReserves === 0n) {
    reasons.push("no_investable_cash");
  }

  const eligible = reasons.length === 0;
  return {
    eligible,
    baseCashMinor,
    investableCashMinor: eligible ? availableAfterReserves : 0n,
    emergencyFundGapMinor,
    reasons,
  };
}
