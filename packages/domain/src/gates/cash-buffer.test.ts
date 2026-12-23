import { describe, expect, it } from "vitest";

import { evaluateCashBufferGate, type CashGateInput } from "./cash-buffer.js";

/** Expenses of Rp 20.000 a month and a full emergency fund of three months. */
const input = (changes: Partial<CashGateInput> = {}): CashGateInput => ({
  periodBudgetMinor: 200_000n,
  confirmedFreeCashMinor: 500_000n,
  upcomingNeedMinor: 0n,
  committedPurchasesMinor: 0n,
  requiredCashBufferMinor: 0n,
  monthlyExpensesMinor: 2_000_000n,
  emergencyFundCurrentMinor: 6_000_000n,
  emergencyFundTargetMinor: 6_000_000n,
  ...changes,
});

describe("evaluateCashBufferGate", () => {
  it("caps cash by period budget and deducts commitments and buffer", () => {
    expect(evaluateCashBufferGate(input({ committedPurchasesMinor: 25_000n, requiredCashBufferMinor: 50_000n }))).toEqual({
      allows: "everything",
      baseCashMinor: 200_000n,
      availableCashMinor: 125_000n,
      missingCashMinor: 0n,
      investableCashMinor: 125_000n,
      emergencyFundCurrentMinor: input().emergencyFundCurrentMinor,
      emergencyFundFloorMinor: 2_000_000n,
      emergencyFundGapMinor: 0n,
      reasons: [],
    });
  });

  it("tells how much is short before anything is left", () => {
    expect(evaluateCashBufferGate(input({ committedPurchasesMinor: 150_000n, requiredCashBufferMinor: 90_000n }))).toMatchObject({ availableCashMinor: 0n, missingCashMinor: 40_000n });
  });

  it("uses confirmed free cash when it is lower than the budget", () => {
    expect(evaluateCashBufferGate(input({ periodBudgetMinor: 500_000n, confirmedFreeCashMinor: 200_000n, requiredCashBufferMinor: 50_000n })).investableCashMinor).toBe(150_000n);
  });

  it("sets apart what is needed soon before it looks at the budget", () => {
    expect(evaluateCashBufferGate(input({ upcomingNeedMinor: 300_000n })).investableCashMinor).toBe(200_000n);
    expect(evaluateCashBufferGate(input({ upcomingNeedMinor: 420_000n })).investableCashMinor).toBe(80_000n);
    expect(evaluateCashBufferGate(input({ upcomingNeedMinor: 900_000n }))).toMatchObject({ allows: "nothing", investableCashMinor: 0n, reasons: ["no_investable_cash"] });
  });

  it.each([
    [0n, "nothing", ["emergency_fund_below_floor", "emergency_fund_below_target"]],
    [1_999_999n, "nothing", ["emergency_fund_below_floor", "emergency_fund_below_target"]],
    [2_000_000n, "money_market", ["emergency_fund_below_target"]],
    [5_999_999n, "money_market", ["emergency_fund_below_target"]],
    [6_000_000n, "everything", []],
    [9_000_000n, "everything", []],
  ] as const)("with %d in the emergency fund it allows %s", (emergencyFundCurrentMinor, allows, reasons) => {
    const result = evaluateCashBufferGate(input({ emergencyFundCurrentMinor }));
    expect(result).toMatchObject({ allows, reasons, availableCashMinor: 200_000n, investableCashMinor: allows === "nothing" ? 0n : 200_000n });
    expect(result.emergencyFundGapMinor).toBe(emergencyFundCurrentMinor < 6_000_000n ? 6_000_000n - emergencyFundCurrentMinor : 0n);
  });

  it("lets the floor be moved", () => {
    const below = input({ emergencyFundCurrentMinor: 3_000_000n });
    expect(evaluateCashBufferGate(below).allows).toBe("money_market");
    expect(evaluateCashBufferGate(below, { floorMonths: 2 })).toMatchObject({ allows: "nothing", emergencyFundFloorMinor: 4_000_000n });
    expect(evaluateCashBufferGate(input({ emergencyFundCurrentMinor: 0n }), { floorMonths: 0 }).allows).toBe("money_market");
  });

  it("holds the floor when the target is lower", () => {
    expect(evaluateCashBufferGate(input({ emergencyFundCurrentMinor: 1_500_000n, emergencyFundTargetMinor: 1_000_000n }))).toMatchObject({ allows: "nothing", emergencyFundGapMinor: 0n, reasons: ["emergency_fund_below_floor"] });
  });

  it("reports no investable cash without returning a negative amount", () => {
    expect(evaluateCashBufferGate(input({ periodBudgetMinor: 100_000n, committedPurchasesMinor: 75_000n, requiredCashBufferMinor: 50_000n }))).toMatchObject({ allows: "nothing", investableCashMinor: 0n, reasons: ["no_investable_cash"] });
  });

  it("rejects negative monetary inputs", () => {
    for (const field of Object.keys(input())) {
      expect(() => evaluateCashBufferGate(input({ [field]: -1n }))).toThrow(/non-negative/u);
    }
  });
});
