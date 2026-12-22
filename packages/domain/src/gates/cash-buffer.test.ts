import { describe, expect, it } from "vitest";

import { evaluateCashBufferGate } from "./cash-buffer.js";

const completeEmergencyFund = {
  emergencyFundCurrentMinor: 6_000_000n,
  emergencyFundTargetMinor: 6_000_000n,
};

describe("evaluateCashBufferGate", () => {
  it("caps cash by period budget and deducts commitments and buffer", () => {
    expect(
      evaluateCashBufferGate({
        periodBudgetMinor: 200_000n,
        confirmedFreeCashMinor: 500_000n,
        committedPurchasesMinor: 25_000n,
        requiredCashBufferMinor: 50_000n,
        ...completeEmergencyFund,
      }),
    ).toEqual({
      eligible: true,
      baseCashMinor: 200_000n,
      investableCashMinor: 125_000n,
      emergencyFundGapMinor: 0n,
      reasons: [],
    });
  });

  it("uses confirmed free cash when it is lower than the budget", () => {
    expect(
      evaluateCashBufferGate({
        periodBudgetMinor: 500_000n,
        confirmedFreeCashMinor: 200_000n,
        committedPurchasesMinor: 0n,
        requiredCashBufferMinor: 50_000n,
        ...completeEmergencyFund,
      }).investableCashMinor,
    ).toBe(150_000n);
  });

  it("hard-blocks investing when the emergency fund is below target", () => {
    expect(
      evaluateCashBufferGate({
        periodBudgetMinor: 200_000n,
        confirmedFreeCashMinor: 200_000n,
        committedPurchasesMinor: 0n,
        requiredCashBufferMinor: 0n,
        emergencyFundCurrentMinor: 4_500_000n,
        emergencyFundTargetMinor: 6_000_000n,
      }),
    ).toEqual({
      eligible: false,
      baseCashMinor: 200_000n,
      investableCashMinor: 0n,
      emergencyFundGapMinor: 1_500_000n,
      reasons: ["emergency_fund_below_target"],
    });
  });

  it("reports no investable cash without returning a negative amount", () => {
    expect(
      evaluateCashBufferGate({
        periodBudgetMinor: 100_000n,
        confirmedFreeCashMinor: 150_000n,
        committedPurchasesMinor: 75_000n,
        requiredCashBufferMinor: 50_000n,
        ...completeEmergencyFund,
      }),
    ).toMatchObject({
      eligible: false,
      investableCashMinor: 0n,
      reasons: ["no_investable_cash"],
    });
  });

  it("rejects negative monetary inputs", () => {
    expect(() =>
      evaluateCashBufferGate({
        periodBudgetMinor: -1n,
        confirmedFreeCashMinor: 0n,
        committedPurchasesMinor: 0n,
        requiredCashBufferMinor: 0n,
        ...completeEmergencyFund,
      }),
    ).toThrow(/non-negative/u);
  });
});
