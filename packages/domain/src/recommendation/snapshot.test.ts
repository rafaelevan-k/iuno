import { describe, expect, it } from "vitest";

import { RECOMMENDATION_POLICY_V1 } from "../scoring/index.js";
import { decide, SNAPSHOT_VERSION, toDecisionInput, type DecisionSnapshot } from "./index.js";

const FREE = { percent: "0", fixed: "0", minimum: "0" };
const snapshot: DecisionSnapshot = {
  version: SNAPSHOT_VERSION,
  policyVersion: "policy-v1",
  evaluatedAt: "2026-12-24T03:00:00.000Z",
  today: "2026-12-24",
  neededBy: "2036-12-24",
  neededByFrom: "goal",
  goal: { id: "goal", name: "Rumah", status: "active", targetDate: "2036-12-24" },
  request: { amount: "1000000", confirmedFreeCash: "900000.5", committedPurchases: "100000", assetClasses: ["bond_fund"], instrumentIds: null },
  finances: { version: 1, since: "2026-12-01", monthlyExpenses: "5000000", emergencyFundCurrent: "15000000", emergencyFundTarget: "15000000", liquidityNeed: "50000", monthlyContribution: "200000" },
  risk: { version: 1, maxInstrumentRiskLevel: 4, knowledgeScore: 80, largestLossPercent: 20 },
  limits: { settingsVersion: 0, cashBuffer: "25000", maxAssetClassExposure: { bond_fund: "100" }, maxIssuerExposure: "100", excludedInstrumentIds: [], excludedIssuers: ["Dilarang"] },
  portfolio: {
    cash: "0", isCashIncomplete: true,
    holdings: [{ instrumentId: "lama", name: "Lama", assetClass: "bond_fund", issuer: "M", category: "Umum", riskLevel: 2, value: "123456.78", isRepaid: false, pricedAt: null, isPriceCurrent: false }],
  },
  targetAllocation: { bond_fund: "100" },
  candidates: [{
    id: "obligasi", assetClass: "bond_fund", symbol: null, name: "Obligasi", issuer: "M", currency: "IDR", status: "active", verifiedOn: "2026-12-01",
    facts: { minimumOrder: "10000", lotSize: "0.0001", fees: { buy: FREE, sell: FREE }, riskLevel: 2, horizonMonthsMinimum: 12, liquidity: { access: "daily", settlementDays: 2, lockUpMonths: 0 }, category: "Umum", benchmark: "Indeks", couponRate: null, couponsPerYear: null, faceValue: null, maturityDate: null, rating: null },
    price: { marketSnapshotId: "price", unitPrice: "1523.4567", asOf: "2026-12-23T10:00:00.000Z", receivedAt: "2026-12-23T10:05:00.000Z", source: "manual", isFlagged: true },
    metrics: { annual_cost: { value: "1", factId: "fact" }, return_1y: { gap: "short_history" } },
  }],
};

describe("toDecisionInput", () => {
  it("reads every amount exactly", () => {
    const { context, monthlyContributionMinor, baselineSince, isCashIncomplete, metrics } = toDecisionInput(snapshot);
    expect(context).toMatchObject({
      evaluatedAt: new Date(snapshot.evaluatedAt), today: "2026-12-24", neededBy: "2036-12-24", goalStatus: "active", maxInstrumentRiskLevel: 4, knowledgeScore: 80,
      cash: { periodBudgetMinor: 100_000_000n, confirmedFreeCashMinor: 90_000_050n, upcomingNeedMinor: 5_000_000n, committedPurchasesMinor: 10_000_000n, requiredCashBufferMinor: 2_500_000n, monthlyExpensesMinor: 500_000_000n, emergencyFundCurrentMinor: 1_500_000_000n, emergencyFundTargetMinor: 1_500_000_000n },
      portfolio: { cashMinor: 0n, positions: [{ instrumentId: "lama", valueMinor: 12_345_678n, pricedAt: null, isPriceCurrent: false }] },
      limits: { maxIssuerExposure: "100", excludedIssuers: ["Dilarang"] },
    });
    expect({ monthlyContributionMinor, baselineSince, isCashIncomplete }).toEqual({ monthlyContributionMinor: 20_000_000n, baselineSince: "2026-12-01", isCashIncomplete: true });
    expect(metrics.get("obligasi")!.get("annual_cost")).toEqual({ value: "1", factId: "fact" });
  });

  it("decides the same after the snapshot was written down and read back", () => {
    const readBack = JSON.parse(JSON.stringify(snapshot)) as DecisionSnapshot;
    const decision = decide(toDecisionInput(readBack), RECOMMENDATION_POLICY_V1);
    expect(decision).toEqual(decide(toDecisionInput(snapshot), RECOMMENDATION_POLICY_V1));
    expect(decision.screening.cash.availableCashMinor).toBe(72_500_050n);
  });

  it("knows the signals that counted, and still reads a snapshot from before there were any", () => {
    expect(toDecisionInput(snapshot).context.behaviorSignals).toBeUndefined();
    expect(toDecisionInput({ ...snapshot, behaviorSignals: [{ id: "sinyal", type: "budget_drift" }] }).context.behaviorSignals).toEqual(["budget_drift"]);
  });

  it("refuses a version that it does not know", () => {
    expect(() => toDecisionInput({ ...snapshot, version: "snapshot-v2" as never })).toThrow(RangeError);
  });
});
