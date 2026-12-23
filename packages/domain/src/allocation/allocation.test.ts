import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { CANDIDATE_KINDS, candidateKindOf, evaluateEligibility, isSingleCompany, type Candidate, type EligibilityContext, type Position } from "../eligibility/index.js";
import type { InstrumentClass } from "../instruments/index.js";
import { SCORE_COMPONENTS, type CandidateScore, type ComponentScore } from "../scoring/index.js";
import {
  AMOUNT_STEP_MINOR, MAX_MONTHS_OF_SAVING, MAX_OPTIONS_PER_KIND, MAX_PURCHASES, PLAN_CONSTRAINTS, PLAN_WEIGHTS, planAllocation, PRICE_BUFFER_PERCENT, WORST_FEE_PERCENT,
  type AllocationInput, type AllocationPlan, type TargetAllocation,
} from "./index.js";

const FREE = { percent: "0", fixed: "0", minimum: "0" };
const rupiah = (amount: number) => BigInt(Math.round(amount * 100));
const NOW = new Date("2026-12-24T10:00:00+07:00");
const NO_LIMITS = { money_market_fund: "100", bond_fund: "100", equity_fund: "100", equity: "100", government_bond: "100", corporate_bond: "100" };

type Changes = Partial<Omit<Candidate, "facts" | "price">> & { facts?: Partial<Candidate["facts"]>; price?: string };
function candidate(id: string, assetClass: InstrumentClass, { facts, price = "1000", ...changes }: Changes = {}): Candidate {
  const isFund = assetClass.endsWith("_fund");
  return {
    id, assetClass, symbol: assetClass === "government_bond" ? "ORI026" : null, name: id, issuer: `Penerbit ${id}`, currency: "IDR", status: "active", verifiedOn: "2026-12-01", price: { unitPrice: price, asOf: NOW },
    facts: {
      minimumOrder: isFund ? "10000" : "0", lotSize: isFund ? "0.0001" : assetClass === "equity" ? "100" : "1", fees: { buy: FREE, sell: FREE }, riskLevel: 1, horizonMonthsMinimum: 0, liquidity: { access: "daily", settlementDays: 1, lockUpMonths: 0 },
      category: "Umum", benchmark: "IHSG", couponRate: "6", couponsPerYear: 12, faceValue: isFund || assetClass === "equity" ? null : "1000000", maturityDate: isFund || assetClass === "equity" ? null : "2030-01-01", rating: "AAA", ...facts,
    },
    ...changes,
  };
}

type Situation = {
  cash?: number; target?: TargetAllocation; positions?: Position[]; ledgerCash?: number; limits?: Record<string, string>; issuerLimit?: string; monthly?: number;
  emergencyFund?: number; buffer?: number; scores?: Record<string, number>;
};
const position = (assetClass: InstrumentClass, value: number, changes: Partial<Position> = {}): Position => ({ instrumentId: `held-${assetClass}`, assetClass, issuer: null, category: null, valueMinor: rupiah(value), ...changes });

/** Takes the candidates through the real screening; only the scores are given. */
function inputOf(candidates: readonly Candidate[], { cash = 200_000, target = {}, positions = [], ledgerCash = 0, limits = {}, issuerLimit = "100", monthly = 200_000, emergencyFund = 30_000_000, buffer = 0, scores = {} }: Situation = {}): AllocationInput {
  const context: EligibilityContext = {
    evaluatedAt: NOW, today: "2026-12-24", neededBy: "2040-01-01", goalStatus: "active",
    cash: { periodBudgetMinor: rupiah(cash), confirmedFreeCashMinor: rupiah(cash), upcomingNeedMinor: 0n, committedPurchasesMinor: 0n, requiredCashBufferMinor: rupiah(buffer), monthlyExpensesMinor: rupiah(10_000_000), emergencyFundCurrentMinor: rupiah(emergencyFund), emergencyFundTargetMinor: rupiah(30_000_000) },
    portfolio: { cashMinor: rupiah(ledgerCash), positions }, maxInstrumentRiskLevel: 7, knowledgeScore: 100,
    limits: { maxAssetClassExposure: { ...NO_LIMITS, ...limits }, maxIssuerExposure: issuerLimit, excludedInstrumentIds: [], excludedIssuers: [] },
  };
  const screening = evaluateEligibility(context, candidates, { enabledKinds: CANDIDATE_KINDS, emergencyFundFloorMonths: 1, singleCompanyKnowledge: 0, priceMaxAgeDays: { money_market_fund: 5, bond_fund: 5, equity_fund: 5, equity: 5, government_bond: 5, corporate_bond: 5 } });
  const component: ComponentScore = { weight: 0, score: null, completeness: 0, measures: [] };
  const eligible = new Set(screening.candidates.flatMap(({ id, eligible: isEligible }) => isEligible ? [id] : []));
  const given = candidates.filter(({ id }) => eligible.has(id)).map((item): CandidateScore => ({
    id: item.id, kind: candidateKindOf(item), rank: 1, total: String(scores[item.id] ?? 50), completeness: "100", confidence: "high",
    components: Object.fromEntries(SCORE_COMPONENTS.map((name) => [name, component])) as CandidateScore["components"], policyVersion: "test", formulaVersion: "test",
  }));
  return { screening, candidates, scores: given, positions, limits: context.limits, targetAllocation: target, monthlyContributionMinor: rupiah(monthly) };
}
const plan = (candidates: readonly Candidate[], situation?: Situation) => planAllocation(inputOf(candidates, situation));
const bought = ({ purchases }: AllocationPlan) => Object.fromEntries(purchases.map(({ candidateId, grossMinor }) => [candidateId, Number(grossMinor / 100n)]));

const moneyMarket = candidate("pasar-uang", "money_market_fund");
const bonds = candidate("obligasi", "bond_fund");
const shares = candidate("saham", "equity_fund");

describe("planAllocation with Rp200.000", () => {
  const target = { money_market_fund: "20", bond_fund: "40", equity_fund: "40" };

  it("buys what the target asks for", () => {
    const result = plan([moneyMarket, bonds, shares], { target });
    expect(result).toMatchObject({ action: "CONSIDER_BUY", remainingCashMinor: 0n, constraints: ["cash"], saving: null, points: { closeness: "100", score: "100", cost: "100", total: "100" } });
    expect(bought(result)).toEqual({ "pasar-uang": 40_000, obligasi: 80_000, saham: 80_000 });
    expect(result.purchases[0]).toMatchObject({ kind: "bond_fund", quantity: "80", limitedBy: "cash" });
  });

  it("buys a share by the lot, with room for its fee and a higher price", () => {
    const share = candidate("TLKM", "equity", { price: "900", facts: { fees: { buy: { percent: "0.15", fixed: "0", minimum: "0" }, sell: FREE } } });
    const result = plan([share], { target: { equity: "100" } });
    // Two lots are Rp180.000; at 3% more that is Rp185.400, and its fee is Rp278,10.
    expect(result.purchases).toEqual([{ candidateId: "TLKM", kind: "equity", quantity: "200", grossMinor: rupiah(180_000), priceBufferMinor: rupiah(5_400), feeMinor: rupiah(278.1), totalMinor: rupiah(185_678.1), limitedBy: "lot_size" }]);
    expect(result).toMatchObject({ remainingCashMinor: rupiah(14_321.9), constraints: ["lot_size"] });
  });

  it("says how much is missing when one lot is too much", () => {
    const share = candidate("BBCA", "equity", { price: "9000", facts: { fees: { buy: { percent: "0.15", fixed: "0", minimum: "0" }, sell: FREE } } });
    // One lot is Rp900.000; at 3% more Rp927.000, and its fee is Rp1.390,50.
    expect(plan([share], { target: { equity: "100" } })).toEqual({
      action: "ACCUMULATE_CASH", investableCashMinor: rupiah(200_000), purchases: [], remainingCashMinor: rupiah(200_000), constraints: ["minimum_purchase"], points: null, formulaVersion: "allocation-v1",
      saving: { purpose: "purchase", candidateId: "BBCA", minimumMinor: rupiah(928_390.5), gapMinor: rupiah(728_390.5), months: 4, constraint: "minimum_purchase" },
    });
  });

  it("does not plan a purchase that a small rise of the price makes impossible", () => {
    const share = candidate("PAS", "equity", { price: "1990" });
    const input = inputOf([share], { target: { equity: "100" } });
    expect(input.screening.candidates[0]).toMatchObject({ eligible: true });
    expect(planAllocation(input)).toMatchObject({ action: "ACCUMULATE_CASH", saving: { minimumMinor: rupiah(204_970), gapMinor: rupiah(4_970), months: 1, constraint: "minimum_purchase" } });
  });
});

describe("planAllocation", () => {
  it("fills the class that is furthest below its target first", () => {
    const positions = [position("bond_fund", 5_000_000), position("equity_fund", 4_000_000)];
    expect(bought(plan([bonds, shares], { positions, target: { bond_fund: "50", equity_fund: "50" } }))).toEqual({ saham: 200_000 });
    // From 5.0 and 4.0 to 5.5 and 5.5.
    expect(bought(plan([bonds, shares], { cash: 2_000_000, positions, target: { bond_fund: "50", equity_fund: "50" } }))).toEqual({ obligasi: 500_000, saham: 1_500_000 });
  });

  it("takes the better score within a kind, and never compares two kinds", () => {
    const other = candidate("a-lain", "bond_fund");
    expect(bought(plan([other, bonds], { target: { bond_fund: "100" }, scores: { obligasi: 60, "a-lain": 40 } }))).toEqual({ obligasi: 200_000 });
    const target = { bond_fund: "40", equity_fund: "60" };
    expect(plan([bonds, shares], { target, scores: { obligasi: 90, saham: 10 } })).toEqual(plan([bonds, shares], { target, scores: { obligasi: 10, saham: 90 } }));
  });

  it("does not let a slightly better score win from a much lower fee", () => {
    const expensive = candidate("mahal", "bond_fund", { facts: { fees: { buy: { percent: "5", fixed: "0", minimum: "0" }, sell: FREE } } });
    expect(bought(plan([expensive, bonds], { target: { bond_fund: "100" }, scores: { mahal: 60, obligasi: 55 } }))).toEqual({ obligasi: 200_000 });
    expect(bought(plan([expensive, bonds], { target: { bond_fund: "100" }, scores: { mahal: 90, obligasi: 40 } }))).toEqual({ mahal: 190_000 });
  });

  it("does not split money over orders that each cost a fixed fee", () => {
    const fees = { buy: { percent: "0", fixed: "5000", minimum: "0" }, sell: FREE };
    const [one, two] = ["satu", "dua"].map((id, index) => candidate(id, index === 0 ? "bond_fund" : "equity_fund", { facts: { fees } }));
    const target = { bond_fund: "90", equity_fund: "10" };
    expect(bought(plan([one!, two!], { target }))).toEqual({ satu: 190_000 });
    expect(Object.keys(bought(plan([bonds, shares], { target })))).toEqual(["obligasi", "saham"]);
  });

  it("stops at the limit of a class and of an issuer", () => {
    const target = { equity: "100" };
    const [first, second] = ["A", "B"].map((id) => candidate(id, "equity", { price: "100", facts: { lotSize: "1" } }));
    const byClass = plan([first!], { cash: 1_000_000, target, limits: { equity: "30" } });
    expect(byClass).toMatchObject({ constraints: ["asset_class_exposure"], purchases: [{ grossMinor: rupiah(300_000), limitedBy: "asset_class_exposure" }] });
    const byIssuer = plan([first!, second!], { cash: 1_000_000, target, issuerLimit: "10", scores: { A: 60, B: 50 } });
    expect(bought(byIssuer)).toEqual({ A: 100_000, B: 100_000 });
    expect(byIssuer.constraints).toEqual(["issuer_exposure"]);
    const sameCompany = plan([{ ...first!, issuer: "PT Sama" }, { ...second!, issuer: "pt  sama" }], { cash: 1_000_000, target, issuerLimit: "10" });
    expect(sameCompany.purchases.reduce((sum, { grossMinor }) => sum + grossMinor, 0n)).toBe(rupiah(100_000));
    const held = [position("corporate_bond", 60_000, { issuer: "Penerbit A" })];
    expect(bought(plan([first!], { cash: 940_000, positions: held, target, issuerLimit: "10" }))).toEqual({ A: 40_000 });
  });

  it("leaves money alone when more would lead away from the target", () => {
    // The one class that can be bought is short of 40; half of the cash that would lie idle joins it.
    const result = plan([moneyMarket], { target: { money_market_fund: "20", equity_fund: "80" } });
    expect(bought(result)).toEqual({ "pasar-uang": 120_000 });
    expect(result).toMatchObject({ remainingCashMinor: rupiah(80_000), constraints: ["target_reached"] });
    // (242.000 + 1.000.000) / 2, which is not a multiple of the large steps of the search.
    expect(bought(plan([moneyMarket], { cash: 1_000_000, target: { money_market_fund: "24.2", equity_fund: "75.8" } }))).toEqual({ "pasar-uang": 621_000 });
  });

  it("does not take money that is kept for something else as a reason to buy", () => {
    const positions = [position("money_market_fund", 6_000_000), position("equity_fund", 4_000_000)];
    const target = { money_market_fund: "25", equity_fund: "75" };
    expect(plan([moneyMarket], { positions, target, ledgerCash: 10_000_000 })).toMatchObject({ action: "HOLD", constraints: ["target_reached"] });
  });

  it("looks past better scores that are too large to help", () => {
    const large = ["a", "b", "c"].map((id) => candidate(id, "bond_fund", { facts: { minimumOrder: "190000" } }));
    const target = { bond_fund: "10", equity_fund: "90" };
    expect(bought(plan([...large, bonds], { target, positions: [position("bond_fund", 60_000)], scores: { a: 90, b: 90, c: 90 } }))).toEqual({ obligasi: 83_000 });
  });

  it("holds when what can be bought is already above its target", () => {
    const positions = [position("money_market_fund", 5_000_000), position("equity_fund", 5_000_000)];
    const result = plan([moneyMarket], { positions, target: { money_market_fund: "20", equity_fund: "80" } });
    expect(result).toMatchObject({ action: "HOLD", purchases: [], constraints: ["target_reached"], saving: { candidateId: "pasar-uang", constraint: "target_reached" } });
  });

  it("holds when nothing that passed has a place in the target", () => {
    expect(plan([shares], { target: { bond_fund: "100" } })).toMatchObject({ action: "HOLD", constraints: ["no_target"], saving: null });
    expect(plan([], { target: { bond_fund: "100" } })).toMatchObject({ action: "HOLD", constraints: [], saving: null });
    expect(plan([candidate("lama", "bond_fund", { status: "inactive" as Candidate["status"] })], { target: { bond_fund: "100" } })).toMatchObject({ action: "HOLD", saving: null });
    expect(plan([shares], { target: { equity_fund: "100" }, limits: { equity_fund: "0" } })).toMatchObject({ action: "HOLD", saving: null });
  });

  it("holds when saving for it would take too long", () => {
    const share = candidate("BBCA", "equity", { price: "9000" });
    const months = (monthly: number) => plan([share], { target: { equity: "100" }, monthly });
    expect(months(31_000)).toMatchObject({ action: "ACCUMULATE_CASH", saving: { gapMinor: rupiah(727_000), months: 24 } });
    expect(months(30_000)).toMatchObject({ action: "HOLD", saving: { months: 25 } });
    expect(months(0)).toMatchObject({ action: "ACCUMULATE_CASH", saving: { months: null } });
  });

  it("saves for the one that needs the least", () => {
    const [near, far] = [candidate("z-dekat", "equity", { price: "3000" }), candidate("a-jauh", "equity", { price: "9000" })];
    expect(plan([far, near], { target: { equity: "100" } }).saving).toMatchObject({ candidateId: "z-dekat", minimumMinor: rupiah(309_000), months: 1 });
  });

  it("counts what the cash buffer still needs", () => {
    const result = plan([bonds], { cash: 200_000, buffer: 350_000, target: { bond_fund: "100" } });
    expect(result).toMatchObject({ action: "ACCUMULATE_CASH", investableCashMinor: 0n, saving: { minimumMinor: rupiah(10_000), gapMinor: rupiah(160_000), months: 1 } });
  });

  it("puts the emergency fund first", () => {
    const target = { equity_fund: "100" };
    expect(plan([moneyMarket, shares], { target, emergencyFund: 4_000_000 })).toMatchObject({
      action: "ACCUMULATE_CASH", purchases: [], saving: { purpose: "emergency_fund", candidateId: null, minimumMinor: rupiah(10_000_000), gapMinor: rupiah(6_000_000), months: 30, constraint: null },
    });
    expect(bought(plan([moneyMarket, shares], { target, emergencyFund: 20_000_000 }))).toEqual({ "pasar-uang": 200_000 });
    expect(plan([shares], { target, emergencyFund: 20_000_000 })).toMatchObject({ action: "ACCUMULATE_CASH", saving: { purpose: "emergency_fund", minimumMinor: rupiah(30_000_000), gapMinor: rupiah(10_000_000) } });
  });

  it("makes three purchases at most, and says so when a fourth would help", () => {
    const bond = candidate("ORI", "government_bond", { price: "10000", facts: { faceValue: "10000" } });
    const four = [moneyMarket, bonds, shares, bond];
    const target = { money_market_fund: "25", bond_fund: "25", equity_fund: "25", government_bond: "25" };
    const result = plan(four, { cash: 1_000_000, target });
    expect(result.purchases).toHaveLength(MAX_PURCHASES);
    expect(result.constraints).toContain("purchase_count");
    expect(plan(four.slice(0, 3), { cash: 1_000_000, target }).constraints).not.toContain("purchase_count");
  });

  it("gives the same plan whatever the order of its input", () => {
    const candidates = ["c", "a", "b", "e", "d"].map((id) => candidate(id, "bond_fund"));
    const given = inputOf(candidates, { target: { bond_fund: "100" } });
    const expected = planAllocation(given);
    expect(bought(expected)).toEqual({ a: 200_000 });
    expect(planAllocation({ ...given, candidates: [...given.candidates].reverse(), scores: [...given.scores].reverse() })).toEqual(expected);
  });

  it("refuses scores that do not belong to the screening", () => {
    const given = inputOf([bonds, shares], { target: { bond_fund: "100" } });
    expect(() => planAllocation({ ...given, scores: given.scores.slice(1) })).toThrow(/obligasi/u);
    const screening = { ...given.screening, candidates: given.screening.candidates.map((item) => ({ ...item, eligible: false })) };
    expect(() => planAllocation({ ...given, screening })).toThrow(/let through/u);
  });
});

/** The same rules, written again without looking at the code of the plan. */
describe("every plan", () => {
  let seed = 20_261_224;
  const random = () => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed / 2_147_483_648; };
  const pick = <Item>(...items: Item[]) => items[Math.floor(random() * items.length)]!;
  const between = (low: number, high: number) => Math.round(low + random() * (high - low));
  const classes = ["money_market_fund", "bond_fund", "equity_fund", "equity", "government_bond", "corporate_bond"] as const;

  function randomCase(): [Candidate[], Situation] {
    const candidates = Array.from({ length: between(1, 5) }, (_item, index) => {
      const assetClass = pick(...classes);
      const isBond = assetClass.endsWith("_bond");
      return candidate(`k${index}`, assetClass, {
        issuer: pick("Satu", "Dua", "Tiga"), symbol: pick("ORI026", "FR0100"),
        price: isBond ? `${between(900_000, 1_050_000)}` : `${between(50, 4_000)}.${between(0, 9_999)}`,
        facts: {
          minimumOrder: pick("0", "10000", "99999.5", "100000", "1000000"), lotSize: assetClass.endsWith("_fund") ? "0.0001" : isBond ? "1" : pick("1", "100"),
          fees: { buy: { percent: pick("0", "0.15", "1", "2.5"), fixed: pick("0", "0", "2500"), minimum: pick("0", "0", "5000") }, sell: FREE },
        },
      });
    });
    let rest = 100;
    const target = Object.fromEntries(classes.map((assetClass) => { const share = pick(0, 0, between(0, rest)); rest -= share; return [assetClass, String(share)]; }));
    return [candidates, {
      target, cash: pick(between(0, 50_000), between(50_000, 500_000), between(500_000, 5_000_000)), ledgerCash: pick(0, between(0, 3_000_000)), buffer: pick(0, 0, 100_000), issuerLimit: pick("5", "10", "25", "100"),
      limits: Object.fromEntries(classes.map((assetClass) => [assetClass, pick("0", "20", "33.33", "60", "100")])), monthly: pick(0, 200_000, 1_000_000), emergencyFund: pick(4_000_000, 20_000_000, 30_000_000, 30_000_000, 30_000_000),
      positions: Array.from({ length: between(0, 4) }, (_item, index) => position(pick(...classes), between(10_000, 5_000_000), { instrumentId: `p${index}`, issuer: pick("SATU", "Dua", null) })),
      scores: Object.fromEntries(candidates.map(({ id }) => [id, between(0, 100)])),
    }];
  }

  it("can be paid, keeps to the lots and limits, and comes nearer to the target", () => {
    const actions = new Map<string, number>();
    for (let round = 0; round < 3_000; round += 1) {
      const [candidates, situation] = randomCase();
      const given = inputOf(candidates, situation);
      const result = planAllocation(given);
      const label = `round ${round}`;
      actions.set(result.action, (actions.get(result.action) ?? 0) + 1);
      expect(result.action === "CONSIDER_BUY", label).toBe(result.purchases.length > 0);
      expect(result.purchases.length, label).toBeLessThanOrEqual(3);

      let spent = 0n;
      let fees = 0n;
      const values = new Map<string, bigint>();
      const add = (key: string, value: bigint) => values.set(key, (values.get(key) ?? 0n) + value);
      for (const item of given.positions) {
        add(item.assetClass, item.valueMinor);
        if (isSingleCompany(item.assetClass) && item.issuer !== null) add(item.issuer.toLowerCase(), item.valueMinor);
      }
      const before = new Map(values);
      for (const { candidateId, quantity, grossMinor, priceBufferMinor, feeMinor, totalMinor } of result.purchases) {
        const { assetClass, issuer, facts, price } = candidates.find(({ id }) => id === candidateId)!;
        expect(given.screening.candidates.find(({ id }) => id === candidateId)!.eligible, label).toBe(true);
        for (const amount of [grossMinor, Number(quantity)]) expect(amount, label).toBeGreaterThan(0);
        for (const amount of [priceBufferMinor, feeMinor]) expect(amount, label).toBeGreaterThanOrEqual(0n);
        expect(totalMinor, label).toBe(grossMinor + priceBufferMinor + feeMinor);
        const lots = Number(quantity) / Number(facts.lotSize);
        expect(Math.abs(lots - Math.round(lots)), label).toBeLessThan(1e-6);
        const value = Number(quantity) * Number(price!.unitPrice) * 100;
        const isFund = assetClass.endsWith("_fund");
        if (isFund) expect(grossMinor % AMOUNT_STEP_MINOR, label).toBe(0n);
        // A fund rounds its units down, and everything else its price up.
        expect(Number(grossMinor) - value, label).toBeGreaterThan(-0.01);
        expect(Number(grossMinor) - value, label).toBeLessThan(isFund ? 100 : 1.01);
        const counted = assetClass.endsWith("_bond") ? Number(quantity) * Number(facts.faceValue) * 100 : Number(grossMinor);
        expect(counted, label).toBeGreaterThanOrEqual(Number(facts.minimumOrder) * 100);
        const { percent, fixed, minimum } = facts.fees!.buy;
        expect(Number(feeMinor), label).toBeGreaterThanOrEqual(Math.max(Number(grossMinor + priceBufferMinor) * Number(percent) / 100 + Number(fixed) * 100, Number(minimum) * 100) - 1e-6);
        spent += totalMinor;
        fees += feeMinor;
        add(assetClass, grossMinor);
        if (isSingleCompany(assetClass)) add(issuer!.toLowerCase(), grossMinor);
      }
      expect(spent, label).toBeLessThanOrEqual(given.screening.cash.investableCashMinor);
      expect(result.remainingCashMinor, label).toBe(given.screening.cash.investableCashMinor - spent);

      if (result.action === "CONSIDER_BUY" && given.screening.cash.emergencyFundGapMinor === 0n) {
        const total = Number(given.screening.portfolioValueMinor);
        const distance = (held: Map<string, bigint>) => classes.reduce((sum, name) => sum + ((Number(given.targetAllocation[name]) * total) / 100 - Number(held.get(name) ?? 0n)) ** 2, 0);
        const cash = Number(given.screening.cash.investableCashMinor);
        const invested = Number(result.purchases.reduce((sum, { grossMinor }) => sum + grossMinor, 0n));
        expect(distance(values) + (cash - invested) ** 2, label).toBeLessThan(distance(before) + cash ** 2);
      }

      const whole = Number(given.screening.portfolioValueMinor - fees);
      for (const [key, value] of values) {
        if (value === before.get(key)) continue;
        const limit = given.limits.maxAssetClassExposure[key as InstrumentClass] ?? given.limits.maxIssuerExposure;
        if (limit !== "100") expect(Number(value) / whole, `${label} ${key}`).toBeLessThanOrEqual(Number(limit) / 100 + 1e-9);
      }
    }
    for (const action of ["CONSIDER_BUY", "ACCUMULATE_CASH", "HOLD"]) expect(actions.get(action), action).toBeGreaterThan(200);
  });

  it("needs exactly the money that it asks for", () => {
    let checked = 0;
    for (let round = 0; round < 1_500; round += 1) {
      const [candidates, situation] = randomCase();
      const { saving } = plan(candidates, situation);
      if (saving === null || saving.purpose !== "purchase") continue;
      checked += 1;
      // The money that is saved is in the bank and in the ledger.
      const later = (extraMinor: bigint) => {
        const extra = Number(extraMinor) / 100;
        const base = inputOf(candidates, situation).screening.portfolioValueMinor - (situation.positions ?? []).reduce((sum, { valueMinor }) => sum + valueMinor, 0n);
        const missing = Number(saving.gapMinor - (saving.minimumMinor - inputOf(candidates, situation).screening.cash.investableCashMinor)) / 100;
        return plan(candidates, { ...situation, cash: situation.cash! + extra, ledgerCash: Number(base) / 100 + extra - missing });
      };
      expect(later(saving.gapMinor).action, `round ${round}`).toBe("CONSIDER_BUY");
      expect(later(saving.gapMinor - 1n).action, `round ${round}`).not.toBe("CONSIDER_BUY");
    }
    expect(checked).toBeGreaterThan(200);
  });

  it("comes as near to the target as trying every amount does", () => {
    let checked = 0;
    for (let round = 0; round < 250; round += 1) {
      const cash = between(20, 60) * 1_000;
      const options = [candidate("x", "bond_fund"), candidate("y", "equity", { price: String(between(20, 90)), facts: { lotSize: "100" } }), candidate("z", "money_market_fund")];
      const shareX = between(0, 100);
      const shareY = between(0, 100 - shareX);
      const target = { bond_fund: String(shareX), equity: String(shareY), money_market_fund: String(100 - shareX - shareY) };
      const positions = [position("bond_fund", between(0, 100) * 1_000), position("equity", between(0, 100) * 1_000), position("money_market_fund", between(0, 100) * 1_000)];
      const total = cash + positions.reduce((sum, { valueMinor }) => sum + Number(valueMinor) / 100, 0);
      const wanted = [shareX, shareY, 100 - shareX - shareY].map((share, index) => (share * total) / 100 - Number(positions[index]!.valueMinor) / 100);
      const lot = Number(options[1]!.price!.unitPrice) * 100;
      const distance = (amounts: number[]) => amounts.reduce((sum, amount, index) => sum + (wanted[index]! - amount) ** 2, (cash - amounts.reduce((sum, amount) => sum + amount, 0)) ** 2);

      let nearest = distance([0, 0, 0]);
      for (let x = 0; x <= cash; x = x === 0 ? 10_000 : x + 1_000) for (let y = 0; x + y * 1.03 <= cash; y += lot) for (let z = 0; x + y * 1.03 + z <= cash; z = z === 0 ? 10_000 : z + 1_000) {
        if ((x > 0 && shareX === 0) || (y > 0 && shareY === 0) || (z > 0 && 100 - shareX - shareY === 0)) continue;
        nearest = Math.min(nearest, distance([x, y, z]));
      }
      const result = bought(plan(options, { cash, target, positions }));
      const reached = distance(["x", "y", "z"].map((id) => result[id] ?? 0));
      const gain = distance([0, 0, 0]) - nearest;
      if (gain === 0) { expect(result, `round ${round}`).toEqual({}); continue; }
      checked += 1;
      expect((distance([0, 0, 0]) - reached) / gain, `round ${round}`).toBeGreaterThan(0.97);
    }
    expect(checked).toBeGreaterThan(100);
  });

  it("is found quickly, even in a large catalog", () => {
    const candidates = classes.flatMap((assetClass) => Array.from({ length: 20 }, (_item, index) => candidate(`${assetClass}-${String(index).padStart(2, "0")}`, assetClass, { price: assetClass.endsWith("_bond") ? "1000000" : "100" })));
    const started = process.cpuUsage();
    const result = plan(candidates, { cash: 100_000_000, target: Object.fromEntries(classes.map((assetClass) => [assetClass, assetClass === "equity" ? "20" : "16"])), issuerLimit: "10", scores: Object.fromEntries(candidates.map(({ id }, index) => [id, 40 + (index % 20)])) });
    expect(result.action).toBe("CONSIDER_BUY");
    // Not the time that passed: other tests may keep the computer busy.
    expect(process.cpuUsage(started).user / 1_000).toBeLessThan(5_000);
  });
});

describe("docs/allocation.md", () => {
  const document = readFileSync(new URL("../../../../docs/allocation.md", import.meta.url), "utf8");
  const codes = (heading: string) => [...(document.split(`## ${heading}`)[1] ?? "").split("\n## ")[0]!.matchAll(/^\| `([a-z_]+)` \| ([^|]+) \|/gmu)].map(([, code, value]) => [code, value!.trim()]);

  it("states the numbers of the plan", () => {
    expect(document).toContain(`paling banyak ${MAX_PURCHASES} pembelian`);
    expect(document).toContain(`${MAX_OPTIONS_PER_KIND} kandidat terbaik per jenis`);
    expect(document).toContain(`kelipatan Rp${(Number(AMOUNT_STEP_MINOR) / 100).toLocaleString("id-ID")}`);
    expect(document).toContain(`${MAX_MONTHS_OF_SAVING} bulan`);
    expect(document).toContain(`biaya ${WORST_FEE_PERCENT}%`);
    for (const [name, weight] of [["Kedekatan", PLAN_WEIGHTS.closeness], ["Skor", PLAN_WEIGHTS.score], ["Biaya", PLAN_WEIGHTS.cost]]) expect(document).toContain(`| ${name} | ${weight}% |`);
    expect(Object.values(PLAN_WEIGHTS).reduce((sum, weight) => sum + weight, 0)).toBe(100);
  });

  it("states the price buffers and the constraints", () => {
    expect(codes("Cadangan harga")).toEqual(Object.entries(PRICE_BUFFER_PERCENT).filter(([kind]) => kind !== "cash").map(([kind, percent]) => [kind, `${percent}%`]));
    expect(codes("Yang membatasi rencana").map(([code]) => code)).toEqual([...PLAN_CONSTRAINTS]);
  });
});
