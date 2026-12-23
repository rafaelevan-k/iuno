import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { calculateGoalFunding, calculateGoalMoney, requiredMonthlyContribution, type GoalTransaction } from "../goals/index.js";
import { calculateBondFigures, calculateRateEffect, type BondTerms } from "../metrics/index.js";
import {
  isHeldAtPrincipal, NO_CHANGE, runScenario, SCENARIO_ASSUMPTIONS, SCENARIO_LIMITS, SCENARIO_PRESETS,
  type ScenarioGoal, type ScenarioHolding, type ScenarioInput, type ScenarioParameters, type ScenarioProfile,
} from "./index.js";

const rupiah = (amount: number) => BigInt(Math.round(amount * 100));
const NO_TERMS = { couponRate: null, couponsPerYear: null, faceValue: null, maturityDate: null };
const BOND_TERMS = { couponRate: "6", couponsPerYear: 2, faceValue: "1000000", maturityDate: "2031-12-24" } as const;

const holding = (instrumentId: string, assetClass: ScenarioHolding["assetClass"], value: number, changes: Partial<ScenarioHolding> = {}): ScenarioHolding => ({
  instrumentId, assetClass, symbol: null, name: instrumentId, valueMinor: rupiah(value), price: { unitPrice: "1000000", pricedOn: "2026-12-24" }, isRepaid: false, terms: NO_TERMS, ...changes,
});
const bond = (id: string, value: number, changes: Partial<ScenarioHolding> = {}) => holding(id, "government_bond", value, { terms: BOND_TERMS, ...changes });
const profile = (changes: Partial<Record<keyof ScenarioProfile, number>> = {}): ScenarioProfile => {
  const amounts = { monthlyIncomeMinor: 10_000_000, monthlyExpensesMinor: 7_000_000, investableBudgetMinor: 2_000_000, emergencyFundCurrentMinor: 21_000_000, emergencyFundTargetMinor: 21_000_000, requiredCashBufferMinor: 0, ...changes };
  return Object.fromEntries(Object.entries(amounts).map(([name, amount]) => [name, rupiah(amount)])) as ScenarioProfile;
};
const goal = (id: string, target: number, months: number, changes: Partial<ScenarioGoal> = {}): ScenarioGoal => ({ id, targetMinor: rupiah(target), months, isOverdue: false, cashMinor: 0n, holdings: [], ...changes });

const run = (input: Partial<ScenarioInput>, change: Partial<ScenarioParameters> = {}) =>
  runScenario({ today: "2026-12-24", cashMinor: 0n, holdings: [], goals: [], profile: profile(), maxAssetClassExposure: {}, ...input }, { ...NO_CHANGE, ...change });

const everything: ScenarioInput = {
  today: "2026-12-24",
  cashMinor: rupiah(1_234_567.89),
  holdings: [holding("rdpu", "money_market_fund", 333_333.33), holding("rdpt", "bond_fund", 777_777.77), holding("rds", "equity_fund", 1_000_000.01), holding("saham", "equity", 0.01), bond("fr", 5_000_000), holding("korporasi", "corporate_bond", 99)],
  goals: [goal("rumah", 100_000_000, 40, { cashMinor: rupiah(100), holdings: [{ instrumentId: "rds", costBasisMinor: rupiah(777.77) }, { instrumentId: "fr", costBasisMinor: 1n }] }), goal("motor", 20_000_000, 0), goal("lama", 1_000_000, 0, { isOverdue: true })],
  profile: profile({ emergencyFundCurrentMinor: 5_000_000, requiredCashBufferMinor: 100_000 }),
  maxAssetClassExposure: { equity_fund: "10", government_bond: "80" },
};

describe("a scenario without a change", () => {
  it("gives exactly the present situation", () => {
    const { before, after, holdings, uncertainMinor } = runScenario(everything, NO_CHANGE);
    expect(after).toEqual(before);
    expect(before.portfolioMinor).toBe(everything.cashMinor + everything.holdings.reduce((sum, { valueMinor }) => sum + valueMinor, 0n));
    expect(holdings.map(({ beforeMinor, afterMinor, marketDropBps, rateEffect }) => [afterMinor - beforeMinor, marketDropBps, rateEffect])).toEqual(holdings.map(() => [0n, 0, null]));
    expect(uncertainMinor).toBe(0n);
    expect(before.goals.map(({ fundedMinor }) => fundedMinor)).toEqual([rupiah(877.78), 0n, 0n]);
    expect(before.cashFlow).toMatchObject({ monthlyContributionMinor: rupiah(2_000_000), monthlyShortageMinor: 0n, emergencyFundMinor: rupiah(5_000_000), emptyAfterMonths: null, unpaidMinor: 0n });
  });

  it("stays the same when more is spent or invested than comes in", () => {
    const { before, after } = run({ profile: profile({ monthlyExpensesMinor: 12_000_000, investableBudgetMinor: 5_000_000 }) }, { incomeDropMonths: 24 });
    expect(after).toEqual(before);
    expect(before.cashFlow).toMatchObject({ monthlyContributionMinor: rupiah(5_000_000), emergencyFundMinor: rupiah(21_000_000) });
  });
});

describe("a fall of the market", () => {
  it("takes from each class its own part", () => {
    const classes = Object.keys(SCENARIO_ASSUMPTIONS.marketSensitivity) as (keyof typeof SCENARIO_ASSUMPTIONS.marketSensitivity)[];
    const { after, holdings } = run({ cashMinor: rupiah(1_000), holdings: classes.map((assetClass) => holding(assetClass, assetClass, 1_000_000)) }, { marketDropBps: 2_000 });
    expect(Object.fromEntries(holdings.map(({ instrumentId, afterMinor, marketDropBps }) => [instrumentId, [Number(afterMinor) / 100, marketDropBps]]))).toEqual({
      cash: [1_000_000, 0], money_market_fund: [1_000_000, 0], government_bond: [980_000, 200], bond_fund: [970_000, 300], corporate_bond: [940_000, 600], equity_fund: [800_000, 2_000], equity: [800_000, 2_000],
    });
    expect(after.portfolioMinor).toBe(rupiah(6_491_000));
  });

  it("marks a class that the change takes above its limit", () => {
    const holdings = [holding("rds", "equity_fund", 500_000), holding("rdpu", "money_market_fund", 500_000)];
    const { before, after } = run({ holdings, maxAssetClassExposure: { equity_fund: "60", money_market_fund: "50" } }, { marketDropBps: 5_000 });
    expect(before.exposures).toEqual([{ assetClass: "equity_fund", valueMinor: rupiah(500_000), isAboveLimit: false }, { assetClass: "money_market_fund", valueMinor: rupiah(500_000), isAboveLimit: false }]);
    expect(after.exposures).toEqual([{ assetClass: "equity_fund", valueMinor: rupiah(250_000), isAboveLimit: false }, { assetClass: "money_market_fund", valueMinor: rupiah(500_000), isAboveLimit: true }]);
  });

  it("adds the holdings of a class, and counts cash only when there is some", () => {
    const holdings = [holding("a", "equity", 100), holding("b", "equity", 200)];
    expect(run({ holdings, cashMinor: rupiah(50) }).before.exposures.map(({ assetClass, valueMinor }) => [assetClass, valueMinor])).toEqual([["equity", rupiah(300)], ["cash", rupiah(50)]]);
    const missingDeposit = run({ holdings, cashMinor: -rupiah(50) }).before;
    expect(missingDeposit.exposures).toHaveLength(1);
    expect(missingDeposit.portfolioMinor).toBe(rupiah(250));
  });
});

describe("a change of interest rates", () => {
  const terms: BondTerms = { couponPercent: 6, couponsPerYear: 2, maturityDate: "2031-12-24" };

  it("values a bond at par again at the new yield", () => {
    // Ten payments of 3 and the principal, at 3.5% per half year.
    const atSeven = Array.from({ length: 10 }, (_item, index) => 3 / 1.035 ** (index + 1)).reduce((sum, value) => sum + value, 0) + 100 / 1.035 ** 10;
    const { holdings: [outcome] } = run({ holdings: [bond("fr", 1_000_000)] }, { rateChangeBps: 100 });
    expect(Number(outcome!.afterMinor) / 100).toBeCloseTo(atSeven * 10_000, 1);
    expect(outcome!.rateEffect).toMatchObject({ status: "applied" });
    expect(outcome!.rateEffect).toHaveProperty("durationYears", calculateBondFigures(terms, 100, "2026-12-24")!.durationYears);
  });

  it("follows the duration for a small change, and not for a large one", () => {
    const { durationYears, change } = calculateRateEffect(terms, 100, "2026-12-24", 0.0001)!;
    const byDuration = (rateChange: number) => (-durationYears / 1.03) * rateChange;
    expect(change / byDuration(0.0001)).toBeCloseTo(1, 3);
    expect(calculateRateEffect(terms, 100, "2026-12-24", 0.05)!.change).toBeGreaterThan(byDuration(0.05) + 0.015);
    expect(calculateRateEffect(terms, 100, "2026-12-24", -0.05)!.change).toBeGreaterThan(byDuration(-0.05) + 0.02);
    expect(calculateRateEffect(terms, 100, "2026-12-24", 0)!.change).toBe(0);
  });

  it("measures the change against the price without interest", () => {
    // Halfway through a coupon period the interest of 1.5 comes on top of the price.
    const figures = calculateBondFigures(terms, 100, "2027-03-25")!;
    const effect = calculateRateEffect(terms, 100, "2027-03-25", 0.01)!;
    expect(effect.change / figures.rateRiseEffect).toBeCloseTo(1 + 3 * (91 / 182) / 100, 4);
  });

  it("says what is missing when a bond has no duration", () => {
    const { holdings, uncertainMinor, after } = run({
      holdings: [
        bond("tanpa-kupon", 1_000_000, { terms: { ...BOND_TERMS, couponRate: null, couponsPerYear: null } }), bond("tanpa-harga", 0, { price: null }), bond("lewat", 500, { terms: { ...BOND_TERMS, maturityDate: "2026-12-24" }, price: { unitPrice: "1000000", pricedOn: "2026-12-01" } }),
        bond("aneh", 300, { price: { unitPrice: "1", pricedOn: "2026-12-24" } }), holding("rdpt", "bond_fund", 2_000), bond("lengkap", 100),
      ],
    }, { rateChangeBps: 100 });
    expect(holdings.map(({ rateEffect }) => rateEffect)).toMatchObject([
      { status: "unavailable", gap: { code: "missing_facts", facts: ["couponRate", "couponsPerYear"] } }, { status: "unavailable", gap: { code: "no_price" } }, { status: "unavailable", gap: { code: "matured" } },
      { status: "unavailable", gap: { code: "not_calculable" } }, { status: "unavailable", gap: { code: "no_source" } }, { status: "applied" },
    ]);
    expect(holdings.slice(0, 5).every(({ beforeMinor, afterMinor }) => beforeMinor === afterMinor)).toBe(true);
    expect(uncertainMinor).toBe(rupiah(1_002_800));
    expect(after.portfolioMinor).toBeLessThan(rupiah(1_002_900));
  });

  it("leaves alone what does not follow interest rates, and does not guess for shares", () => {
    const { holdings, uncertainMinor } = run({
      holdings: [holding("rdpu", "money_market_fund", 100), bond("SBR013", 100), bond("lunas", 100, { isRepaid: true }), holding("saham", "equity", 100), holding("rds", "equity_fund", 100)],
    }, { rateChangeBps: 500, marketDropBps: 5_000 });
    expect(holdings.map(({ rateEffect, afterMinor }) => [rateEffect?.status, afterMinor])).toEqual([["unaffected", 10_000n], ["unaffected", 10_000n], ["unaffected", 10_000n], ["not_modelled", 5_000n], ["not_modelled", 5_000n]]);
    expect(uncertainMinor).toBe(0n);
  });

  it("recognises the bonds that cannot be traded", () => {
    const isHeld = (symbol: string | null, name: string, assetClass: ScenarioHolding["assetClass"] = "government_bond") => isHeldAtPrincipal({ symbol, name, assetClass });
    expect([isHeld("SBR013", "x"), isHeld("ST012T2", "x"), isHeld("ST012-T4", "x"), isHeld(null, "Sukuk Tabungan ST010"), isHeld("st010", "x")]).toEqual([true, true, true, true, true]);
    expect([isHeld("ORI026", "x"), isHeld("SR021T5", "x"), isHeld("FR0100", "Obligasi"), isHeld("SBR013", "x", "equity"), isHeld(null, "STAR012")]).toEqual([false, false, false, false, false]);
  });

  it("multiplies both effects", () => {
    const only = (change: Partial<ScenarioParameters>) => Number(run({ holdings: [bond("fr", 100_000_000)] }, change).holdings[0]!.afterMinor);
    expect(only({ rateChangeBps: 100, marketDropBps: 5_000 })).toBeCloseTo(only({ rateChangeBps: 100 }) * 0.95, -1);
  });
});

describe("a loss of income", () => {
  const flowOf = (change: Partial<ScenarioParameters>, changes?: Parameters<typeof profile>[0]) => run({ profile: profile(changes) }, change).after.cashFlow!;

  it("is paid from what is left over, then from what is invested, then from the emergency fund", () => {
    // Of 10 million, 7 are spent, 2 are invested, and 1 is left over.
    expect(flowOf({ incomeDropBps: 1_000 })).toMatchObject({ monthlyIncomeMinor: rupiah(9_000_000), monthlyContributionMinor: rupiah(2_000_000), monthlyShortageMinor: 0n });
    expect(flowOf({ incomeDropBps: 2_500 })).toMatchObject({ monthlyContributionMinor: rupiah(500_000), monthlyShortageMinor: 0n, emergencyFundMinor: rupiah(21_000_000), coverageTenths: 30n });
    expect(flowOf({ incomeDropBps: 5_000, incomeDropMonths: 6 })).toMatchObject({ monthlyContributionMinor: 0n, monthlyShortageMinor: rupiah(2_000_000), emergencyFundMinor: rupiah(9_000_000), coverageTenths: 12n, emptyAfterMonths: null, unpaidMinor: 0n });
  });

  it("tells when the emergency fund is empty", () => {
    expect(flowOf({ incomeDropBps: 10_000, incomeDropMonths: 3 })).toMatchObject({ emergencyFundMinor: 0n, unpaidMinor: 0n, emptyAfterMonths: null });
    expect(flowOf({ incomeDropBps: 10_000, incomeDropMonths: 5 })).toMatchObject({ emergencyFundMinor: 0n, unpaidMinor: rupiah(14_000_000), emptyAfterMonths: 3 });
    expect(flowOf({ incomeDropBps: 10_000, incomeDropMonths: 2 }, { emergencyFundCurrentMinor: 0 })).toMatchObject({ emptyAfterMonths: 0, unpaidMinor: rupiah(14_000_000) });
  });

  it("changes what may be bought", () => {
    const { before, after } = run({}, { incomeDropBps: 5_000, incomeDropMonths: 6 });
    expect(before.cashFlow!.gate).toMatchObject({ allows: "everything", investableCashMinor: rupiah(2_000_000), reasons: [] });
    expect(after.cashFlow!.gate).toMatchObject({ allows: "nothing", investableCashMinor: 0n, reasons: ["emergency_fund_below_target", "no_investable_cash"] });
    expect(flowOf({}, { requiredCashBufferMinor: 500_000 }).gate.investableCashMinor).toBe(rupiah(1_500_000));
  });

  it("is unknown without a financial profile, while the rest is still calculated", () => {
    const { after } = run({ profile: null, goals: [goal("rumah", 1_200, 12)], holdings: [holding("saham", "equity", 100)] }, { marketDropBps: 1_000, incomeDropBps: 5_000 });
    expect(after).toMatchObject({ portfolioMinor: rupiah(90), cashFlow: null, goals: [{ requiredMonthlyMinor: rupiah(100), projectedMinor: null }] });
  });
});

describe("goals in a scenario", () => {
  const projected = (goals: ScenarioGoal[], change: Partial<ScenarioParameters> = {}, budget = 2_000_000) =>
    run({ goals, profile: profile({ investableBudgetMinor: budget }) }, change).after.goals.map(({ projectedMinor }) => projectedMinor === null ? null : Number(projectedMinor) / 100);

  it("pays the first goal before the next, and the next one more once the first is ready", () => {
    expect(projected([goal("a", 6_000_000, 4), goal("b", 6_000_000, 6)])).toEqual([6_000_000, 6_000_000]);
    expect(projected([goal("a", 8_000_000, 4), goal("b", 6_000_000, 6)])).toEqual([8_000_000, 4_000_000]);
    expect(projected([goal("b", 6_000_000, 6), goal("a", 8_000_000, 4)])).toEqual([6_000_000, 4_000_000]);
  });

  it("invests less, or catches up after the income is back", () => {
    expect(projected([goal("a", 12_000_000, 6)], { contributionChangeBps: -5_000 })).toEqual([6_000_000]);
    expect(projected([goal("a", 12_000_000, 6)], { contributionChangeBps: 5_000 })).toEqual([12_000_000]);
    expect(projected([goal("a", 12_000_000, 12)], { incomeDropBps: 10_000, incomeDropMonths: 6 })).toEqual([12_000_000]);
    expect(projected([goal("a", 12_000_000, 11)], { incomeDropBps: 10_000, incomeDropMonths: 6 })).toEqual([10_000_000]);
  });

  it("makes one payment for a goal that is due this month, and none for one that is overdue", () => {
    expect(projected([goal("a", 5_000_000, 0), goal("b", 5_000_000, 0, { isOverdue: true })])).toEqual([2_000_000, null]);
    expect(projected([goal("b", 5_000_000, 0, { isOverdue: true }), goal("a", 5_000_000, 0)])).toEqual([null, 2_000_000]);
    expect(run({ goals: [goal("b", 5_000_000, 0, { isOverdue: true })] }).before.goals).toEqual([{ id: "b", fundedMinor: 0n, requiredMonthlyMinor: null, projectedMinor: null }]);
  });

  it("does not add to a goal that is reached, and reaches the target exactly", () => {
    expect(projected([goal("a", 1_000_000, 7, { cashMinor: rupiah(1_500_000) }), goal("b", 1_000_000, 7)])).toEqual([1_500_000, 1_000_000]);
    expect(projected([goal("a", 60_000_000, 1_200)])).toEqual([60_000_000]);
  });

  it("takes the fall of what was bought for it, by the same percentage", () => {
    const linked: GoalTransaction[] = [
      { id: "1", cashMinor: rupiah(1_000_000), occurredAt: "2026-01-01T00:00:00Z" },
      { id: "2", cashMinor: -rupiah(600_000), occurredAt: "2026-01-02T00:00:00Z", units: { instrumentId: "saham", side: "buy", quantityMicros: 1_000_000n, grossMinor: rupiah(600_000), feeMinor: 0n, taxMinor: 0n } },
    ];
    const money = calculateGoalMoney(linked);
    expect(money).toEqual({ cashMinor: rupiah(400_000), holdings: [{ instrumentId: "saham", costBasisMinor: rupiah(600_000) }] });
    expect(calculateGoalFunding(linked)).toBe(rupiah(1_000_000));
    // The shares are worth twice what they cost, which does not count for the goal.
    const { before, after } = run({ holdings: [holding("saham", "equity", 1_200_000)], goals: [goal("a", 2_000_000, 10, money)] }, { marketDropBps: 5_000 });
    expect([before.goals[0]!.fundedMinor, after.goals[0]!.fundedMinor]).toEqual([rupiah(1_000_000), rupiah(700_000)]);
    expect(after.goals[0]!.requiredMonthlyMinor).toBe(requiredMonthlyContribution({ fundedMinor: rupiah(700_000), targetMinor: rupiah(2_000_000), months: 10 }));
    // Sold or without a price: then the change says nothing about it.
    expect(run({ goals: [goal("a", 2_000_000, 10, money)] }, { marketDropBps: 5_000 }).after.goals[0]!.fundedMinor).toBe(rupiah(1_000_000));
    expect(run({ holdings: [holding("saham", "equity", 0)], goals: [goal("a", 2_000_000, 10, money)] }, { marketDropBps: 5_000 }).after.goals[0]!.fundedMinor).toBe(rupiah(1_000_000));
  });
});

describe("the limits and the presets", () => {
  it("refuses what is outside of the limits", () => {
    for (const [name, { minimum, maximum }] of Object.entries(SCENARIO_LIMITS)) {
      expect(() => run({}, { [name]: minimum })).not.toThrow();
      expect(() => run({}, { [name]: maximum })).not.toThrow();
      for (const value of [minimum - 1, maximum + 1, minimum + 0.5]) expect(() => run({}, { [name]: value }), `${name} ${value}`).toThrow(RangeError);
    }
  });

  it("has presets that each change something", () => {
    for (const { id, parameters } of SCENARIO_PRESETS) {
      const { before, after } = runScenario(everything, parameters);
      expect(after, id).not.toEqual(before);
    }
  });

  it("is what docs/scenarios.md says", () => {
    const document = readFileSync(new URL("../../../../docs/scenarios.md", import.meta.url), "utf8").replaceAll("−", "-");
    const rows = (heading: string) => (document.split(`## ${heading}`)[1] ?? "").split("\n## ")[0]!.split("\n").filter((line) => line.startsWith("| `")).map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim().replaceAll("`", "")));
    expect(document).toContain(`\`${SCENARIO_ASSUMPTIONS.version}\``);
    expect(rows("Penurunan pasar")).toEqual(Object.entries(SCENARIO_ASSUMPTIONS.marketSensitivity).map(([assetClass, share]) => [assetClass, `${share}%`]));
    expect(rows("Yang bisa diubah").map(([, limits]) => limits)).toEqual(Object.entries(SCENARIO_LIMITS).map(([name, { minimum, maximum }]) => name === "incomeDropMonths" ? `${minimum} sampai ${maximum}` : `${minimum / 100} sampai ${maximum / 100}`));
    expect(rows("Pilihan siap pakai")).toEqual(SCENARIO_PRESETS.map(({ id, parameters: { rateChangeBps, marketDropBps, incomeDropBps, incomeDropMonths, contributionChangeBps } }) =>
      [id, String(rateChangeBps / 100), `${marketDropBps / 100}%`, incomeDropBps === 0 ? "0%" : `${incomeDropBps / 100}% selama ${incomeDropMonths} bulan`, `${contributionChangeBps / 100}%`]));
  });
});
