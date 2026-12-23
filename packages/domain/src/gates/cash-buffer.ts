import { assertNonNegative } from "../internal/assertions.js";

/** Months of expenses below which nothing at all is bought. */
export const DEFAULT_EMERGENCY_FUND_FLOOR_MONTHS = 1;

export type CashGateReason =
  | "emergency_fund_below_floor"
  | "emergency_fund_below_target"
  | "no_investable_cash";

export type CashGateInput = Readonly<{
  periodBudgetMinor: bigint;
  confirmedFreeCashMinor: bigint;
  /** Part of that cash which is about to be spent on something else. */
  upcomingNeedMinor: bigint;
  committedPurchasesMinor: bigint;
  requiredCashBufferMinor: bigint;
  monthlyExpensesMinor: bigint;
  emergencyFundCurrentMinor: bigint;
  emergencyFundTargetMinor: bigint;
}>;

export type CashGateResult = Readonly<{
  /** `money_market` when the emergency fund still has to grow. */
  allows: "everything" | "money_market" | "nothing";
  baseCashMinor: bigint;
  /** What is left of it for purchases, whatever the emergency fund allows. */
  availableCashMinor: bigint;
  /** What is needed before anything is left at all. */
  missingCashMinor: bigint;
  /** 0 when nothing may be bought. */
  investableCashMinor: bigint;
  emergencyFundCurrentMinor: bigint;
  emergencyFundFloorMinor: bigint;
  /** What it is short of its target. */
  emergencyFundGapMinor: bigint;
  reasons: readonly CashGateReason[];
}>;

function nonNegativeDifference(left: bigint, right: bigint): bigint {
  return left > right ? left - right : 0n;
}

/** How much can be invested now, and in what. The formula is explained in `docs/eligibility.md`. */
export function evaluateCashBufferGate(
  input: CashGateInput,
  { floorMonths = DEFAULT_EMERGENCY_FUND_FLOOR_MONTHS }: { floorMonths?: number } = {},
): CashGateResult {
  for (const [field, value] of Object.entries(input)) {
    assertNonNegative(value, field);
  }

  const freeCashMinor = nonNegativeDifference(input.confirmedFreeCashMinor, input.upcomingNeedMinor);
  const baseCashMinor = input.periodBudgetMinor < freeCashMinor ? input.periodBudgetMinor : freeCashMinor;
  const availableCashMinor = nonNegativeDifference(baseCashMinor, input.committedPurchasesMinor + input.requiredCashBufferMinor);
  const emergencyFundFloorMinor = input.monthlyExpensesMinor * BigInt(floorMonths);
  const emergencyFundGapMinor = nonNegativeDifference(input.emergencyFundTargetMinor, input.emergencyFundCurrentMinor);

  const isBelowFloor = input.emergencyFundCurrentMinor < emergencyFundFloorMinor;
  const reasons: CashGateReason[] = [];
  if (isBelowFloor) reasons.push("emergency_fund_below_floor");
  if (emergencyFundGapMinor > 0n) reasons.push("emergency_fund_below_target");
  if (availableCashMinor === 0n) reasons.push("no_investable_cash");

  const isBlocked = isBelowFloor || availableCashMinor === 0n;
  return {
    allows: isBlocked ? "nothing" : emergencyFundGapMinor > 0n ? "money_market" : "everything",
    baseCashMinor,
    availableCashMinor,
    missingCashMinor: nonNegativeDifference(input.committedPurchasesMinor + input.requiredCashBufferMinor, baseCashMinor),
    investableCashMinor: isBlocked ? 0n : availableCashMinor,
    emergencyFundCurrentMinor: input.emergencyFundCurrentMinor,
    emergencyFundFloorMinor,
    emergencyFundGapMinor,
    reasons,
  };
}
