import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { DEFAULT_SETTINGS } from "../profile/settings.js";

import {
  addMonths,
  ASSET_CLASS_PROFILES,
  calculateGoalFunding,
  findAllocationMismatches,
  goalProgressBps,
  MAX_PROJECTION_MONTHS,
  monthsToTarget,
  projectedGoalAmount,
  requiredMonthlyContribution,
  SUGGESTED_ALLOCATIONS,
  suggestTargetAllocation,
  wholeMonthsUntil,
  type GoalTransaction,
} from "./index.js";

const at = (day: number) => `2026-08-${String(day).padStart(2, "0")}T03:00:00.000Z`;
const cash = (day: number, cashMinor: bigint): GoalTransaction => ({ id: `cash-${day}`, cashMinor, occurredAt: at(day) });
const buy = (day: number, quantityMicros: bigint, grossMinor: bigint, feeMinor = 0n): GoalTransaction => ({
  id: `buy-${day}`,
  cashMinor: -(grossMinor + feeMinor),
  occurredAt: at(day),
  units: { instrumentId: "fund", side: "buy", quantityMicros, grossMinor, feeMinor },
});
const sell = (day: number, quantityMicros: bigint, grossMinor: bigint): GoalTransaction => ({
  id: `sell-${day}`,
  cashMinor: grossMinor,
  occurredAt: at(day),
  units: { instrumentId: "fund", side: "sell", quantityMicros, grossMinor },
});

describe("calculateGoalFunding", () => {
  it.each<[string, GoalTransaction[], bigint]>([
    ["nothing without transactions", [], 0n],
    ["a purchase that was paid from elsewhere", [buy(1, 10n, 200n, 5n)], 205n],
    ["a deposit and the purchase it paid for once", [cash(1, 500n), buy(2, 10n, 200n)], 500n],
    ["only what the deposit did not cover as new money", [cash(1, 150n), buy(2, 10n, 200n)], 200n],
    ["the proceeds of a sale with their gain", [buy(1, 10n, 200n), sell(2, 10n, 260n)], 260n],
    ["the cost of the remaining units after a partial sale", [buy(1, 10n, 200n), sell(2, 4n, 100n)], 220n],
    ["income", [buy(1, 10n, 200n), cash(2, 7n)], 207n],
    ["less after a withdrawal, but never less than the units cost", [buy(1, 10n, 200n), cash(2, 50n), cash(3, -80n)], 200n],
    ["the sale of units that were bought without the goal", [sell(1, 10n, 100n)], 100n],
    ["a sale of more units than the goal has", [buy(1, 10n, 200n), sell(2, 25n, 500n)], 500n],
    ["in the order of time, not of the list", [buy(2, 10n, 200n), cash(1, 500n)], 500n],
  ])("counts %s", (_name, transactions, expected) => {
    expect(calculateGoalFunding(transactions)).toBe(expected);
  });
});

describe("wholeMonthsUntil", () => {
  it.each([
    ["2026-12-22", "2027-12-22", 12],
    ["2026-12-22", "2027-12-21", 11],
    ["2026-12-22", "2027-01-21", 0],
    ["2026-12-22", "2026-12-22", 0],
    ["2026-12-22", "2020-01-01", 0],
    ["2027-01-31", "2027-02-28", 1],
    ["2027-01-31", "2027-02-27", 0],
    ["2028-01-30", "2028-02-29", 1],
  ])("counts from %s to %s", (from, to, months) => {
    expect(wholeMonthsUntil(from, to)).toBe(months);
  });

  it.each(["2026-02-30", "2026-13-01", "2026-1-1", "", "2026-12-22T00:00:00Z"])("refuses %j", (value) => {
    expect(() => wholeMonthsUntil("2026-01-01", value)).toThrow(RangeError);
  });

  it("is undone by addMonths", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2026-12-22", 1)).toBe("2027-01-22");
    expect(addMonths("2026-12-22", 0)).toBe("2026-12-22");
    for (const start of ["2026-12-22", "2027-01-31", "2028-02-29"]) {
      for (let months = 0; months < 60; months += 1) {
        expect(wholeMonthsUntil(start, addMonths(start, months))).toBe(months);
      }
    }
  });
});

describe("requiredMonthlyContribution", () => {
  it.each([
    ["divides what is missing", { fundedMinor: 400n, targetMinor: 1_000n, months: 6 }, 100n],
    ["rounds up, so that the target is reached", { fundedMinor: 0n, targetMinor: 1_000n, months: 3 }, 334n],
    ["is nothing once the target is reached", { fundedMinor: 1_000n, targetMinor: 1_000n, months: 6 }, 0n],
    ["is nothing above the target without months left", { fundedMinor: 1_500n, targetMinor: 1_000n, months: 0 }, 0n],
    ["is everything that is missing without a full month left", { fundedMinor: 400n, targetMinor: 1_000n, months: 0 }, 600n],
    ["is nothing when growth alone is enough", { fundedMinor: 999n, targetMinor: 1_000n, months: 12, annualReturnBps: 600n }, 0n],
    // 6% a year is 0.5% a month: 1,000,000 × 0.005 / (1.005^12 − 1) = 81,066.43
    ["uses the assumed return", { fundedMinor: 0n, targetMinor: 1_000_000n, months: 12, annualReturnBps: 600n }, 81_067n],
  ])("%s", (_name, plan, expected) => {
    expect(requiredMonthlyContribution(plan)).toBe(expected);
  });

  it("is the smallest contribution that reaches the target", () => {
    for (const annualReturnBps of [0n, 1n, 350n, 2_000n]) {
      for (const months of [0, 1, 2, 7, 60, 480]) {
        for (const fundedMinor of [0n, 1n, 123_456n, 99_999_999n]) {
          for (const targetMinor of [1n, 100_000_000n, 12_345_678_901n]) {
            const plan = { fundedMinor, targetMinor, months, annualReturnBps };
            const contributionMinor = requiredMonthlyContribution(plan);
            const label = `${annualReturnBps} ${months} ${fundedMinor} ${targetMinor}`;
            expect(projectedGoalAmount({ ...plan, contributionMinor }) >= targetMinor, label).toBe(true);
            if (contributionMinor > 0n) {
              expect(projectedGoalAmount({ ...plan, contributionMinor: contributionMinor - 1n }) < targetMinor, label).toBe(true);
            }
          }
        }
      }
    }
  });

  it.each([{ months: -1 }, { months: 1.5 }, { fundedMinor: -1n }, { targetMinor: 0n }, { annualReturnBps: -1n }])("refuses %o", (change) => {
    expect(() => requiredMonthlyContribution({ fundedMinor: 0n, targetMinor: 1n, months: 1, ...change })).toThrow(RangeError);
  });
});

describe("monthsToTarget", () => {
  const plan = { fundedMinor: 100n, targetMinor: 1_000n, months: 12 };

  it.each([
    ["counts the months", { contributionMinor: 90n }, 10],
    ["includes the month of a smaller rest", { contributionMinor: 89n }, 11],
    ["takes longer with less", { contributionMinor: 45n }, 20],
    ["is sooner with a return", { contributionMinor: 45n, annualReturnBps: 2_000n }, 17],
    ["is now when it is reached", { fundedMinor: 1_000n, contributionMinor: 0n }, 0],
    ["is now when one contribution in the last month is enough", { months: 0, contributionMinor: 900n }, 0],
    ["is the next month when it is not", { months: 0, contributionMinor: 450n }, 2],
    ["is never without contributions", { contributionMinor: 0n }, null],
    ["is never beyond the limit", { targetMinor: BigInt(MAX_PROJECTION_MONTHS) + 101n, contributionMinor: 1n }, null],
    ["reaches up to the limit", { targetMinor: BigInt(MAX_PROJECTION_MONTHS) + 100n, contributionMinor: 1n }, MAX_PROJECTION_MONTHS],
  ])("%s", (_name, change, expected) => {
    expect(monthsToTarget({ ...plan, ...change })).toBe(expected);
  });
});

describe("goalProgressBps", () => {
  it("shows 100% only when the target is reached", () => {
    expect(goalProgressBps(99_999n, 100_000n)).toBe(9_999n);
    expect(goalProgressBps(100_000n, 100_000n)).toBe(10_000n);
    expect(goalProgressBps(150n, 100n)).toBe(15_000n);
    expect(goalProgressBps(0n, 100n)).toBe(0n);
  });
});

describe("findAllocationMismatches", () => {
  it("names the classes that need more time or more risk", () => {
    expect(findAllocationMismatches({ assetClasses: ["cash", "bond_fund", "equity"], monthsRemaining: 12, maxInstrumentRiskLevel: 3 })).toEqual([
      { code: "HORIZON_TOO_SHORT", assetClass: "equity", minimumMonths: 60 },
      { code: "RISK_ABOVE_LIMIT", assetClass: "equity", riskLevel: 6 },
    ]);
  });

  it("accepts a class at its limits and leaves the risk open without an assessment", () => {
    expect(findAllocationMismatches({ assetClasses: ["equity_fund"], monthsRemaining: 60, maxInstrumentRiskLevel: 5 })).toEqual([]);
    expect(findAllocationMismatches({ assetClasses: ["equity"], monthsRemaining: 60 })).toEqual([]);
    expect(findAllocationMismatches({ assetClasses: ["equity_fund"], monthsRemaining: 59, maxInstrumentRiskLevel: 4 })).toHaveLength(2);
  });

  it("is documented exactly as it is applied", () => {
    const document = readFileSync(new URL("../../../../docs/goals.md", import.meta.url), "utf8");
    for (const [assetClass, { riskLevel, minimumMonths }] of Object.entries(ASSET_CLASS_PROFILES)) {
      expect(document).toContain(`| \`${assetClass}\` | ${riskLevel} | ${minimumMonths} bulan |`);
    }
  });
});

describe("suggestTargetAllocation", () => {
  it.each([
    ["everything in the money market for less than a year", { monthsRemaining: 11, maxInstrumentRiskLevel: 7 }, { money_market_fund: 100 }],
    ["some bonds after a year", { monthsRemaining: 12, maxInstrumentRiskLevel: 7 }, { money_market_fund: 70, bond_fund: 30 }],
    ["stocks after five years", { monthsRemaining: 60, maxInstrumentRiskLevel: 5 }, { money_market_fund: 20, bond_fund: 40, equity_fund: 40 }],
    ["more stocks after ten", { monthsRemaining: 120, maxInstrumentRiskLevel: 7 }, { money_market_fund: 20, bond_fund: 20, equity_fund: 60 }],
    ["bonds in place of stocks above the limit", { monthsRemaining: 120, maxInstrumentRiskLevel: 4 }, { money_market_fund: 20, bond_fund: 80 }],
    ["government bonds in place of bond funds above the limit", { monthsRemaining: 24, maxInstrumentRiskLevel: 2 }, { money_market_fund: 40, government_bond: 60 }],
    ["no government bonds that take longer than the goal", { monthsRemaining: 23, maxInstrumentRiskLevel: 2 }, { money_market_fund: 100 }],
    ["only the money market at the lowest limit", { monthsRemaining: 600, maxInstrumentRiskLevel: 1 }, { money_market_fund: 100 }],
    ["fewer stocks first to keep half of it liquid", { monthsRemaining: 120, maxInstrumentRiskLevel: 7, liquidity: { needMinor: 50n, targetMinor: 100n } }, { money_market_fund: 50, bond_fund: 20, equity_fund: 30 }],
    ["the liquid part rounded up", { monthsRemaining: 120, maxInstrumentRiskLevel: 7, liquidity: { needMinor: 701n, targetMinor: 1_000n } }, { money_market_fund: 71, bond_fund: 20, equity_fund: 9 }],
    ["no more than everything", { monthsRemaining: 120, maxInstrumentRiskLevel: 7, liquidity: { needMinor: 200n, targetMinor: 100n } }, { money_market_fund: 100 }],
  ])("suggests %s", (_name, input, expected) => {
    expect(suggestTargetAllocation(input)).toEqual(expected);
  });

  it("always adds up, suits the goal, and stays within the default limits", () => {
    for (let monthsRemaining = 0; monthsRemaining <= 130; monthsRemaining += 1) {
      for (let maxInstrumentRiskLevel = 1; maxInstrumentRiskLevel <= 7; maxInstrumentRiskLevel += 1) {
        for (const needMinor of [0n, 33n, 100n]) {
          const label = `${monthsRemaining} months, level ${maxInstrumentRiskLevel}, liquid ${needMinor}`;
          const shares = suggestTargetAllocation({ monthsRemaining, maxInstrumentRiskLevel, liquidity: { needMinor, targetMinor: 100n } });
          const assetClasses = Object.keys(shares) as (keyof typeof ASSET_CLASS_PROFILES)[];
          expect(Object.values(shares).reduce((sum, share) => sum + share, 0), label).toBe(100);
          expect(findAllocationMismatches({ assetClasses, monthsRemaining, maxInstrumentRiskLevel }), label).toEqual([]);
          expect(BigInt(shares.money_market_fund ?? 0) >= needMinor, label).toBe(true);
          for (const [assetClass, limit] of Object.entries(DEFAULT_SETTINGS.maxAssetClassExposure)) {
            expect(shares[assetClass as keyof typeof shares] ?? 0, label).toBeLessThanOrEqual(Number(limit));
          }
        }
      }
    }
  });

  it("refuses a negative horizon", () => {
    expect(() => suggestTargetAllocation({ monthsRemaining: -1, maxInstrumentRiskLevel: 1 })).toThrow(RangeError);
  });

  it("is documented exactly as it is applied", () => {
    const document = readFileSync(new URL("../../../../docs/goals.md", import.meta.url), "utf8");
    for (const { minimumMonths, shares } of SUGGESTED_ALLOCATIONS) {
      expect(document).toContain(`| ${minimumMonths} bulan | ${shares.money_market_fund}% | ${shares.bond_fund}% | ${shares.equity_fund}% |`);
    }
  });
});
