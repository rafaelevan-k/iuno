import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { TargetAllocation } from "../allocation/index.js";
import type { BehaviorSignalType } from "../behavior/index.js";
import type { InstrumentClass } from "../instruments/index.js";
import type { MetricType } from "../metrics/index.js";
import { combineTargets } from "../portfolio/index.js";
import { RECOMMENDATION_POLICY_V1, type RecommendationPolicy, type ScoringMetric } from "../scoring/index.js";
import { BASELINE_VALID_MONTHS, decide, decideInStages, MAX_ALTERNATIVES, RECOMMENDATION_ACTIONS, REVIEW_AFTER_MONTHS, type DecisionCandidate, type DecisionInput, type Holding } from "./index.js";

const FREE = { percent: "0", fixed: "0", minimum: "0" };
const rupiah = (amount: number) => BigInt(Math.round(amount * 100));
const NOW = new Date("2026-12-24T10:00:00+07:00");
const DAY_MS = 86_400_000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS);
const NO_LIMITS = { money_market_fund: "100", bond_fund: "100", equity_fund: "100", equity: "100", government_bond: "100", corporate_bond: "100" };

type Changes = Partial<Omit<DecisionCandidate, "facts" | "price">> & { facts?: Partial<DecisionCandidate["facts"]>; price?: Partial<NonNullable<DecisionCandidate["price"]>> | null };
function candidate(id: string, assetClass: InstrumentClass, { facts, price = {}, ...changes }: Changes = {}): DecisionCandidate {
  const isFund = assetClass.endsWith("_fund");
  return {
    id, assetClass, symbol: null, name: id, issuer: `Penerbit ${id}`, currency: "IDR", status: "active", verifiedOn: "2026-12-01",
    price: price === null ? null : { unitPrice: "1000", asOf: daysAgo(1), isFlagged: false, ...price },
    facts: {
      minimumOrder: isFund ? "10000" : "0", lotSize: isFund ? "0.0001" : "100", fees: { buy: FREE, sell: FREE }, riskLevel: 1, horizonMonthsMinimum: 0, liquidity: { access: "daily", settlementDays: 1, lockUpMonths: 0 },
      category: "Umum", benchmark: "IHSG", couponRate: null, couponsPerYear: null, faceValue: null, maturityDate: null, rating: null, ...facts,
    },
    ...changes,
  };
}
const holding = (instrumentId: string, assetClass: InstrumentClass, value: number, changes: Partial<Holding> = {}): Holding => ({
  instrumentId, assetClass, issuer: null, category: null, valueMinor: rupiah(value), name: instrumentId, riskLevel: 1, isRepaid: false, pricedAt: daysAgo(2), isPriceCurrent: true, ...changes,
});

const EVERY_METRIC = Object.fromEntries((["return_1y", "volatility_1y", "volatility_3y", "max_drawdown_1y", "max_drawdown_3y", "positive_months_3y", "excess_return_3y", "annual_cost", "return_on_equity", "debt_to_equity", "daily_traded_value"] as const)
  .map((type) => [type, { value: "1", factId: `fact-${type}` }])) as Partial<Record<MetricType, ScoringMetric>>;

type Situation = {
  cash?: number; target?: TargetAllocation; holdings?: Holding[]; limits?: Record<string, string>; issuerLimit?: string; monthly?: number; emergencyFund?: number; maxRisk?: number;
  signals?: BehaviorSignalType[]; unmeasured?: string[]; assetClasses?: InstrumentClass[]; baselineSince?: string; isCashIncomplete?: boolean; policy?: RecommendationPolicy;
};
function decideFor(candidates: DecisionCandidate[], situation?: Situation) {
  const { input, policy } = inputFor(candidates, situation);
  return decide(input, policy);
}
function inputFor(candidates: DecisionCandidate[], { cash = 200_000, target = { bond_fund: "100" }, holdings = [], limits = {}, issuerLimit = "100", monthly = 200_000, emergencyFund = 30_000_000, maxRisk = 5, signals, unmeasured = [], assetClasses, baselineSince = "2026-12-01", isCashIncomplete = false, policy = RECOMMENDATION_POLICY_V1 }: Situation = {}) {
  const input: DecisionInput = {
    context: {
      evaluatedAt: NOW, today: "2026-12-24", neededBy: "2040-01-01", goalStatus: "active",
      cash: { periodBudgetMinor: rupiah(cash), confirmedFreeCashMinor: rupiah(cash), upcomingNeedMinor: 0n, committedPurchasesMinor: 0n, requiredCashBufferMinor: 0n, monthlyExpensesMinor: rupiah(10_000_000), emergencyFundCurrentMinor: rupiah(emergencyFund), emergencyFundTargetMinor: rupiah(30_000_000) },
      portfolio: { cashMinor: 0n, positions: holdings }, maxInstrumentRiskLevel: maxRisk, knowledgeScore: 100,
      limits: { maxAssetClassExposure: { ...NO_LIMITS, ...limits }, maxIssuerExposure: issuerLimit, excludedInstrumentIds: [], excludedIssuers: [] },
      behaviorSignals: signals,
    },
    assetClasses: assetClasses ?? null,
    candidates,
    metrics: new Map(candidates.map(({ id }) => [id, new Map(unmeasured.includes(id) ? [] : Object.entries(EVERY_METRIC) as [MetricType, ScoringMetric][])])),
    targetAllocation: target, monthlyContributionMinor: rupiah(monthly), isCashIncomplete, baselineSince,
  };
  return { input, policy };
}

const bonds = candidate("obligasi", "bond_fund");
/** Asks for so much information that a candidate without metrics is known too little. */
const STRICT: RecommendationPolicy = { ...RECOMMENDATION_POLICY_V1, confidence: { medium: 90, high: 95 } };

describe("the six actions", () => {
  it("considers buying what fits", () => {
    const result = decideFor([bonds]);
    expect(result).toMatchObject({ action: "CONSIDER_BUY", holdReason: null, watched: [], reviews: [], unjudged: [], alternatives: [], confidence: { level: "high", reasons: ["complete"] }, reviewOn: "2027-03-24", formulaVersion: "decision-v1" });
    expect(result.plan.purchases).toMatchObject([{ candidateId: "obligasi", grossMinor: rupiah(200_000) }]);
  });

  it("keeps the money while the emergency fund is below a month", () => {
    expect(decideFor([bonds], { emergencyFund: 4_000_000 })).toMatchObject({ action: "ACCUMULATE_CASH", plan: { purchases: [], saving: { purpose: "emergency_fund" } }, targetAllocation: { money_market_fund: "100" }, confidence: { level: "high" } });
  });

  it("saves for a purchase that comes within reach", () => {
    const share = candidate("BBCA", "equity", { price: { unitPrice: "9000" } });
    const waits = (monthly: number) => decideFor([share], { target: { equity: "100" }, monthly });
    // Rp727.000 is missing.
    expect(waits(727_000)).toMatchObject({ action: "ACCUMULATE_CASH", plan: { saving: { months: 1 } }, reviewOn: "2027-01-24" });
    expect(waits(400_000)).toMatchObject({ action: "ACCUMULATE_CASH", plan: { saving: { months: 2 } }, reviewOn: "2027-02-24" });
    expect(waits(100_000)).toMatchObject({ action: "ACCUMULATE_CASH", reviewOn: "2027-03-24" });
    expect(waits(0)).toMatchObject({ action: "ACCUMULATE_CASH", plan: { saving: { months: null } }, reviewOn: "2027-03-24" });
  });

  it("watches what would take years to save for", () => {
    const share = candidate("BBCA", "equity", { price: { unitPrice: "9000" } });
    expect(decideFor([share], { target: { equity: "100" }, monthly: 10_000 })).toMatchObject({ action: "WATCH", watched: [{ candidateId: "BBCA", reason: "saving_takes_too_long" }], plan: { purchases: [] }, reviewOn: "2027-01-24" });
  });

  it("watches what is known too little to buy", () => {
    const result = decideFor([bonds], { unmeasured: ["obligasi"], policy: STRICT });
    expect(result).toMatchObject({ action: "WATCH", watched: [{ candidateId: "obligasi", reason: "score_incomplete" }], plan: { purchases: [] }, alternatives: [], confidence: { level: "low", reasons: ["score_incomplete"] } });
    expect(result.scores).toHaveLength(1);
  });

  it("buys something that is known instead, when there is any", () => {
    const known = candidate("z-dikenal", "bond_fund", { facts: { fees: { buy: { percent: "4", fixed: "0", minimum: "0" }, sell: FREE } } });
    const result = decideFor([bonds, known], { unmeasured: ["obligasi"], policy: STRICT });
    expect(result).toMatchObject({ action: "CONSIDER_BUY", watched: [], alternatives: ["obligasi"], confidence: { level: "high" } });
    expect(result.plan.purchases.map(({ candidateId }) => candidateId)).toEqual(["z-dikenal"]);
  });

  it("holds when the target is reached, and when there is no place for anything", () => {
    const holdings = [holding("obligasi", "bond_fund", 5_000_000), holding("saham", "equity_fund", 5_000_000)];
    expect(decideFor([bonds], { holdings, target: { bond_fund: "20", equity_fund: "80" } })).toMatchObject({ action: "HOLD", holdReason: "target_reached" });
    expect(decideFor([bonds], { target: { cash: "100" } })).toMatchObject({ action: "HOLD", holdReason: "no_target", unjudged: [] });
    expect(decideFor([bonds], { target: { equity_fund: "100" }, assetClasses: ["bond_fund"] })).toMatchObject({ action: "HOLD", holdReason: "no_target" });
    expect(decideFor([candidate("berisiko", "bond_fund", { facts: { riskLevel: 6 } })])).toMatchObject({ action: "HOLD", holdReason: "nothing_suits" });
  });

  it("asks for a review when something that is held breaks a limit", () => {
    const holdings = [holding("obligasi", "bond_fund", 9_000_000), holding("saham", "equity_fund", 1_000_000)];
    const result = decideFor([bonds], { holdings, target: { bond_fund: "20", equity_fund: "80" }, limits: { bond_fund: "80" } });
    expect(result).toMatchObject({ action: "REVIEW", holdReason: null, reviews: [{ code: "asset_class_over_limit", assetClass: "bond_fund", limit: "80" }], reviewOn: "2027-01-24" });
  });

  it("does not guess when nothing could be judged", () => {
    const unknown = { action: "INSUFFICIENT_DATA", confidence: { level: "low", reasons: ["candidates_unjudged"] }, plan: { purchases: [], saving: null }, freshUntil: null };
    expect(decideFor([])).toMatchObject({ ...unknown, unjudged: [] });
    expect(decideFor([candidate("tanpa-harga", "bond_fund", { price: null })])).toMatchObject({ ...unknown, unjudged: ["tanpa-harga"] });
    expect(decideFor([candidate("lama", "bond_fund", { price: { asOf: daysAgo(60) } })])).toMatchObject({ ...unknown, unjudged: ["lama"] });
    expect(decideFor([candidate("belum-dicek", "bond_fund", { verifiedOn: null })])).toMatchObject({ ...unknown, unjudged: ["belum-dicek"] });
  });

  it("does not call it missing data when something known rules it out as well", () => {
    expect(decideFor([candidate("berisiko", "bond_fund", { price: null, facts: { riskLevel: 6 } })])).toMatchObject({ action: "HOLD", holdReason: "nothing_suits", unjudged: [] });
  });
});

describe("patterns in what the user did lately", () => {
  const shares = candidate("saham", "equity_fund", { facts: { riskLevel: 5 } });

  it("suggest no amount until the budget is confirmed", () => {
    expect(decideFor([bonds], { signals: ["budget_drift"] })).toMatchObject({ action: "REVIEW", isHeldBack: true, holdReason: null, reviews: [], unjudged: [], scores: [], plan: { purchases: [], saving: null }, reviewOn: "2027-01-24" });
    // The emergency fund still comes first, and what does not suit anyway is not held back.
    expect(decideFor([bonds], { signals: ["budget_drift"], emergencyFund: 4_000_000 })).toMatchObject({ action: "ACCUMULATE_CASH", plan: { purchases: [] } });
    expect(decideFor([candidate("berisiko", "bond_fund", { facts: { riskLevel: 6 } })], { signals: ["budget_drift"] })).toMatchObject({ action: "HOLD", holdReason: "nothing_suits", isHeldBack: false });
  });

  it("suggest nothing aggressive until the risk profile is assessed again", () => {
    expect(decideFor([shares], { target: { equity_fund: "100" }, signals: ["risk_drift"] })).toMatchObject({ action: "REVIEW", isHeldBack: true });
    const both = decideFor([shares, bonds], { target: { equity_fund: "50", bond_fund: "50" }, signals: ["risk_drift"] });
    expect(both).toMatchObject({ action: "CONSIDER_BUY", isHeldBack: true });
    expect(both.plan.purchases.map(({ candidateId }) => candidateId)).toEqual(["obligasi"]);
  });

  it("are looked at before asking for more data", () => {
    const unknown = candidate("tanpa-harga", "equity_fund", { price: null });
    expect(decideFor([shares, unknown], { target: { equity_fund: "100" }, signals: ["risk_drift"] })).toMatchObject({ action: "REVIEW", unjudged: ["tanpa-harga"] });
  });

  it("hold back what could be saved for as well", () => {
    const share = candidate("BBCA", "equity", { price: { unitPrice: "9000" } });
    expect(decideFor([share], { target: { equity: "100" }, signals: ["budget_drift"] })).toMatchObject({ action: "REVIEW", plan: { saving: null } });
  });

  it("change nothing when they are about something else", () => {
    const signals: BehaviorSignalType[] = ["fomo", "loss_aversion", "recency_bias"];
    expect(decideFor([bonds], { signals })).toEqual(decideFor([bonds]));
  });
});

describe("what comes with the action", () => {
  it("never offers more than three alternatives, and only what is wanted and let through", () => {
    const others = ["a", "b", "c", "d", "e"].map((id) => candidate(id, "bond_fund"));
    const result = decideFor([...others, candidate("saham", "equity_fund"), candidate("berisiko", "bond_fund", { facts: { riskLevel: 6 } })]);
    const bought = result.plan.purchases.map(({ candidateId }) => candidateId);
    expect(result.alternatives).toHaveLength(MAX_ALTERNATIVES);
    expect(new Set([...result.alternatives, ...bought]).size).toBe(MAX_ALTERNATIVES + bought.length);
    expect(result.alternatives.every((id) => others.some((other) => other.id === id))).toBe(true);
  });

  it("lowers the confidence for every gap in what is known", () => {
    const confidence = (situation: Situation, item = bonds) => decideFor([item], situation).confidence;
    const flagged = candidate("obligasi", "bond_fund", { price: { isFlagged: true } });
    expect(confidence({}, flagged)).toEqual({ level: "medium", reasons: ["price_flagged"] });
    expect(confidence({ holdings: [holding("saham", "equity_fund", 1_000, { isPriceCurrent: false, pricedAt: null })] })).toEqual({ level: "medium", reasons: ["holdings_without_price"] });
    expect(confidence({ holdings: [holding("saham", "equity_fund", 1_000, { isPriceCurrent: false, isRepaid: true })] })).toEqual({ level: "high", reasons: ["complete"] });
    expect(confidence({ isCashIncomplete: true })).toEqual({ level: "medium", reasons: ["cash_incomplete"] });
    expect(confidence({ baselineSince: "2025-12-24" })).toEqual({ level: "high", reasons: ["complete"] });
    expect(confidence({ baselineSince: "2025-12-23" })).toEqual({ level: "medium", reasons: ["baseline_old"] });
    expect(confidence({ isCashIncomplete: true, baselineSince: "2025-01-01" }, flagged).reasons).toEqual(["price_flagged", "cash_incomplete", "baseline_old"]);
  });

  it("is less sure about waiting when something could not be judged", () => {
    const share = candidate("BBCA", "equity", { price: { unitPrice: "9000" } });
    const unknown = candidate("TLKM", "equity", { price: null });
    expect(decideFor([share, unknown], { target: { equity: "100" } })).toMatchObject({ action: "ACCUMULATE_CASH", unjudged: ["TLKM"], confidence: { level: "medium", reasons: ["candidates_unjudged"] } });
    expect(decideFor([bonds, candidate("lain", "bond_fund", { price: null })])).toMatchObject({ action: "CONSIDER_BUY", unjudged: ["lain"], confidence: { level: "high" } });
  });

  it("counts the price of what is saved for among the prices that it used", () => {
    const decision = decideFor([candidate("saham", "equity", { price: { unitPrice: "5000", asOf: daysAgo(2) } })], { cash: 200_000, target: { equity: "100" } });
    expect(decision).toMatchObject({ action: "ACCUMULATE_CASH", scores: [], pricesFrom: { oldest: daysAgo(2), newest: daysAgo(2) } });
    expect(decision.freshUntil).not.toBeNull();
  });

  it("holds until the first of its prices is too old", () => {
    const share = candidate("saham", "equity_fund", { price: { asOf: daysAgo(3) } });
    const result = decideFor([bonds, share], { target: { bond_fund: "50", equity_fund: "50" }, holdings: [holding("lama", "bond_fund", 1_000, { pricedAt: daysAgo(9) })] });
    const { bond_fund, equity_fund } = RECOMMENDATION_POLICY_V1.eligibility.priceMaxAgeDays;
    expect(result.plan.purchases).toHaveLength(2);
    expect(result.freshUntil).toEqual(new Date(Math.min(daysAgo(1).getTime() + (bond_fund + 1) * DAY_MS, daysAgo(3).getTime() + (equity_fund + 1) * DAY_MS)));
    expect(result.pricesFrom).toEqual({ oldest: daysAgo(9), newest: daysAgo(1) });
  });

  it("finds everything that is held and does not fit any more", () => {
    const holdings = [
      holding("satu", "equity", 3_000_000, { issuer: "PT Sama" }), holding("dua", "corporate_bond", 2_000_000, { issuer: "pt  sama" }),
      holding("berisiko", "equity_fund", 1_000_000, { riskLevel: 6 }), holding("lunas", "government_bond", 4_000_000, { isRepaid: true, riskLevel: 7 }), holding("entah", "bond_fund", 0, { riskLevel: null }),
    ];
    // Of Rp10.200.000, new cash included.
    expect(decideFor([], { holdings, issuerLimit: "25", limits: { equity: "29.41", government_bond: "10" } }).reviews).toEqual([
      { code: "asset_class_over_limit", assetClass: "equity", actual: "29.42", limit: "29.41" },
      { code: "issuer_over_limit", issuer: "pt  sama", actual: "49.02", limit: "25" },
      { code: "risk_above_limit", instrumentId: "berisiko", actual: "6", limit: "5" },
      { code: "repaid", instrumentId: "lunas" },
    ]);
  });

  it("gives the same decision whatever the order of its input", () => {
    const candidates = ["c", "a", "b", "e", "d"].map((id) => candidate(id, "bond_fund"));
    const withoutOrder = ({ screening, scores, ...rest }: ReturnType<typeof decideFor>) => ({ ...rest, screening: new Map(screening.candidates.map((item) => [item.id, item])), scores: new Map(scores.map((item) => [item.id, item])) });
    expect(withoutOrder(decideFor([...candidates].reverse()))).toEqual(withoutOrder(decideFor(candidates)));
  });
});

describe("combineTargets", () => {
  it("names each stage before it starts, and decides the same", () => {
    const { input, policy } = inputFor([bonds]);
    const stages = decideInStages(input, policy);
    const named: string[] = [];
    let step = stages.next();
    for (; !step.done; step = stages.next()) named.push(step.value);
    expect(named).toEqual(["eligibility", "scoring", "allocation"]);
    expect(step.value).toEqual(decide(input, policy));
  });

  it("weighs every goal by its amount", () => {
    const goals = [
      { targetMinor: 300n, sharesBps: new Map([["bond_fund", 10_000n]]) },
      { targetMinor: 100n, sharesBps: new Map([["bond_fund", 5_000n], ["equity_fund", 5_000n], ["cash", 0n]]) },
    ];
    expect(combineTargets(goals)).toEqual({ bond_fund: "87.5", equity_fund: "12.5" });
    expect(combineTargets([])).toEqual({});
  });
});

describe("docs/recommendations.md", () => {
  const document = readFileSync(new URL("../../../../docs/recommendations.md", import.meta.url), "utf8").replaceAll("\r\n", "\n");

  it("names every action, with when it is looked at again", () => {
    const rows = [...document.matchAll(/^\| `([A-Z_]+)` \|.*\| (\d+) bulan \|$/gmu)].map(([, action, months]) => [action, Number(months)] as const);
    expect(new Set(rows.map(([action]) => action))).toEqual(new Set(RECOMMENDATION_ACTIONS));
    for (const [action, months] of rows) expect(REVIEW_AFTER_MONTHS[action as keyof typeof REVIEW_AFTER_MONTHS]).toBe(months);
  });

  it("states the other numbers", () => {
    expect(document).toContain(`paling banyak ${MAX_ALTERNATIVES}, dan`);
    expect(document).toContain(`lebih lama dari ${BASELINE_VALID_MONTHS} bulan`);
  });
});
