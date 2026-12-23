import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { DEFAULT_ELIGIBILITY_POLICY, type Candidate, type Position } from "../eligibility/index.js";
import { METRIC_UNITS, type MetricType } from "../metrics/index.js";
import { DEFAULT_SETTINGS } from "../profile/index.js";
import {
  findPolicyProblems,
  MAX_PAST_RETURN_POINTS,
  measureForUser,
  PAST_RETURN_MEASURES,
  PERSONAL_MEASURES,
  RECOMMENDATION_POLICY_V1,
  SCORE_COMPONENTS,
  scoreCandidates,
  type RecommendationPolicy,
  type ScoringCandidate,
  type ScoringContext,
  type ScoringMetric,
} from "./index.js";

const V1 = RECOMMENDATION_POLICY_V1;
const FREE = { percent: "0", fixed: "0", minimum: "0" };
const rupiah = (amount: number) => BigInt(amount) * 100n;

const fund: Candidate = {
  id: "fund", assetClass: "equity_fund", symbol: null, name: "Dana Saham", issuer: "Manajer Satu", currency: "IDR", status: "active", verifiedOn: "2026-12-01", price: null,
  facts: {
    minimumOrder: "10000", lotSize: "0.0001", fees: { buy: { percent: "1", fixed: "0", minimum: "0" }, sell: FREE }, riskLevel: 5, horizonMonthsMinimum: 60, liquidity: { access: "daily", settlementDays: 7, lockUpMonths: 0 },
    category: "Saham", benchmark: "IHSG", couponRate: null, couponsPerYear: null, faceValue: null, maturityDate: null, rating: null,
  },
};
const bond: Candidate = { ...fund, id: "bond", assetClass: "government_bond", symbol: "ORI026", issuer: "Pemerintah", facts: { ...fund.facts, riskLevel: 2, horizonMonthsMinimum: 24, maturityDate: "2030-12-24", liquidity: { access: "periodic", settlementDays: 2, lockUpMonths: 12 } } };
const metric = (value: string, name = value): ScoringMetric => ({ value, factId: `fact-${name}` });
const fundMetrics: [MetricType, ScoringMetric][] = [
  ["volatility_3y", metric("20")], ["max_drawdown_3y", metric("-30")], ["excess_return_3y", metric("-1.5")], ["positive_months_3y", metric("55")], ["annual_cost", metric("2.75")],
];
const entry = (candidate: Candidate = fund, metrics: Iterable<[MetricType, ScoringMetric]> = fundMetrics): ScoringCandidate => ({
  candidate, metrics: new Map(metrics), assessment: { id: candidate.id, eligible: true, reasons: [], smallestPurchase: null },
});
const position = (changes: Partial<Position>): Position => ({ instrumentId: "other", assetClass: "equity_fund", issuer: null, category: null, valueMinor: rupiah(1_000_000), ...changes });
const context = (changes: Partial<ScoringContext> = {}): ScoringContext => ({
  today: "2026-12-24", neededBy: "2034-06-24", targetAllocation: { equity_fund: "40", government_bond: "20" }, portfolioValueMinor: rupiah(10_000_000), investableCashMinor: rupiah(1_000_000), positions: [], maxInstrumentRiskLevel: 5, ...changes,
});
const score = (entries: readonly ScoringCandidate[], given = context(), policy: RecommendationPolicy = V1) => scoreCandidates(entries, given, policy);

describe("scoreCandidates", () => {
  it("adds up the points of every measure", () => {
    // Worked out by hand: horizon 90 of 60 months is 150% (75), the margin is 0 of −2…2 (50), 7 days of 14…1 (53.8462), costs 1% of 4…0 (75).
    const [result] = score([entry()], context({ positions: [position({ valueMinor: rupiah(1_000_000) })] }));
    expect(Object.fromEntries(Object.entries(result!.components).map(([name, { score: points }]) => [name, points]))).toEqual({
      goalFit: "75", // 70% × (40 − 10) / 40 + 30% × 75
      riskFit: "50",
      liquidityFit: "53.8462",
      diversificationBenefit: "100",
      quality: "50", // 40% × 50 + 30% × 50 + 30% × 50
      costEfficiency: "57.5", // 70% × 50 + 30% × 75
    });
    expect(result).toMatchObject({ id: "fund", kind: "equity_fund", rank: 1, total: "65.0769", completeness: "100", confidence: "high", policyVersion: "policy-v1", formulaVersion: "score-v1" });
  });

  it("shows every measure with its value and the fact behind it", () => {
    const { components } = score([entry()])[0]!;
    expect(components.quality.measures[0]).toEqual({ measure: "max_drawdown_3y", weight: 40, value: "-30", factId: "fact--30", gap: null, score: "50" });
    expect(components.riskFit.measures[0]).toEqual({ measure: "risk_margin", weight: 50, value: "0", factId: null, gap: null, score: "50" });
    expect(SCORE_COMPONENTS.flatMap((name) => components[name].measures).filter(({ factId }) => factId !== null)).toHaveLength(fundMetrics.length);
  });

  it("gives nothing for what is unknown, and says so", () => {
    const known = score([entry()])[0]!;
    const without = score([entry(fund, [["volatility_3y", { gap: "short_history" }], ["annual_cost", metric("2.75")]])])[0]!;
    expect(without.components.quality).toMatchObject({ score: null, completeness: 0, measures: [{ gap: "not_calculated", value: null, score: null }, {}, {}] });
    expect(without.components.riskFit).toMatchObject({ score: "25", completeness: 50 });
    expect(without.components.riskFit.measures[1]).toMatchObject({ measure: "volatility_3y", gap: "short_history", score: null });
    expect(without).toMatchObject({ completeness: "75", confidence: "medium" });
    expect(Number(without.total)).toBeCloseTo(Number(known.total) - 15 * 0.5 - 20 * 0.25, 4);
  });

  it("never lowers a score when something becomes known", () => {
    for (const { measure } of SCORE_COMPONENTS.flatMap((name) => V1.measures.equity_fund![name])) {
      if (measure in PERSONAL_MEASURES) continue;
      const type = measure as MetricType;
      for (const value of ["-1000", "0", "1000"]) {
        const others = fundMetrics.filter(([name]) => name !== type);
        expect(Number(score([entry(fund, [...others, [type, metric(value)]])])[0]!.total)).toBeGreaterThanOrEqual(Number(score([entry(fund, others)])[0]!.total));
      }
    }
  });

  it("lowers the confidence with what is missing", () => {
    const confidence = (metrics: [MetricType, ScoringMetric][], given?: ScoringContext) => score([entry(fund, metrics)], given)[0]!.confidence;
    expect(confidence(fundMetrics)).toBe("high");
    expect(confidence(fundMetrics.slice(1))).toBe("high"); // 90
    expect(confidence(fundMetrics.slice(2))).toBe("medium"); // 84
    expect(confidence([])).toBe("medium"); // 68
    expect(confidence([], context({ targetAllocation: null }))).toBe("low"); // 50.5
  });

  it("says that there is no target instead of taking one", () => {
    const { components } = score([entry()], context({ targetAllocation: null }))[0]!;
    expect(components.goalFit).toMatchObject({ completeness: 30, measures: [{ measure: "class_need", gap: "no_target", score: null }, {}] });
  });

  it("ranks within a kind only", () => {
    const share: Candidate = { ...fund, id: "share", assetClass: "equity", facts: { ...fund.facts, riskLevel: 4 } };
    const worse: Candidate = { ...fund, id: "a-worse", facts: { ...fund.facts, liquidity: { access: "daily", settlementDays: 13, lockUpMonths: 0 } } };
    const result = score([entry(worse), entry(share), entry(bond, []), entry(fund)]);
    expect(result.map(({ id, kind, rank }) => [id, kind, rank])).toEqual([
      ["share", "equity", 1], ["fund", "equity_fund", 1], ["a-worse", "equity_fund", 2], ["bond", "retail_government_bond", 1],
    ]);
  });

  it("gives the same answer for the same input, whatever its order", () => {
    const same = ["c", "a", "b"].map((id) => entry({ ...fund, id }));
    const result = score(same);
    expect(result.map(({ id, rank }) => [id, rank])).toEqual([["a", 1], ["b", 2], ["c", 3]]);
    expect(new Set(result.map(({ total }) => total)).size).toBe(1);
    expect(JSON.stringify(score([...same].reverse()))).toBe(JSON.stringify(result));
  });

  it("puts the one that is better known first when the points are equal", () => {
    // The worst drawdown earns as little as an unknown one.
    const others = fundMetrics.filter(([name]) => name !== "max_drawdown_3y");
    const result = score([entry({ ...fund, id: "a-unknown" }, others), entry({ ...fund, id: "b-known" }, [...others, ["max_drawdown_3y", metric("-50")]])]);
    expect(result.map(({ id }) => id)).toEqual(["b-known", "a-unknown"]);
    expect(result[0]!.total).toBe(result[1]!.total);
  });

  it("refuses a candidate that was not let through", () => {
    expect(() => score([{ ...entry(), assessment: { ...entry().assessment, eligible: false } }])).toThrow(/not let through/u);
    expect(() => score([{ ...entry(), assessment: { ...entry().assessment, id: "someone-else" } }])).toThrow(/not let through/u);
    expect(() => score([entry({ ...bond, symbol: "FR0100" })])).toThrow(/no measures for tradable_government_bond/u);
  });

  it("cannot be decided by past returns", () => {
    for (const kind of DEFAULT_ELIGIBILITY_POLICY.enabledKinds) {
      const candidate: Candidate = { ...fund, assetClass: kind === "retail_government_bond" ? "government_bond" : kind as Candidate["assetClass"], symbol: "ORI026", facts: { ...bond.facts, liquidity: fund.facts.liquidity } };
      const withReturns = (value: string) => Number(score([entry(candidate, [...PAST_RETURN_MEASURES].map((name) => [name as MetricType, metric(value)]))])[0]!.total);
      expect(withReturns("1000") - withReturns("-1000"), kind).toBeLessThanOrEqual(MAX_PAST_RETURN_POINTS);
    }
  });

  it("follows the weights of the policy", () => {
    const heavier = { ...V1, version: "policy-v2", weights: { ...V1.weights, goalFit: 35, costEfficiency: 0 } };
    expect(score([entry()], context(), heavier)[0]).toMatchObject({ policyVersion: "policy-v2", total: "72.9519" });
    expect(score([entry()])[0]).toMatchObject({ policyVersion: "policy-v1", total: "69.4519" });
  });
});

describe("measureForUser", () => {
  const measure = (candidate: Candidate, changes: Partial<ScoringContext> = {}) => measureForUser(candidate, context(changes), 90);

  it("compares the class with its target", () => {
    const need = (held: number, target?: string) => measure(fund, { positions: [position({ valueMinor: rupiah(held) })], targetAllocation: target === undefined ? {} : { equity_fund: target } }).class_need;
    expect(need(0, "40")).toEqual({ value: "100" });
    expect(need(1_000_000, "40")).toEqual({ value: "75" });
    expect(need(6_000_000, "40")).toEqual({ value: "-50" });
    expect(need(0)).toEqual({ value: "0" });
  });

  it("measures how much time there is to spare", () => {
    expect(measure(fund, { neededBy: "2031-12-24" }).horizon_headroom).toEqual({ value: "100" });
    expect(measure({ ...fund, facts: { ...fund.facts, horizonMonthsMinimum: 0 } }).horizon_headroom).toEqual({ value: "200" });
    expect(measure({ ...fund, facts: { ...fund.facts, horizonMonthsMinimum: null } }).horizon_headroom).toEqual({ gap: "missing_facts" });
  });

  it("measures the months between the end of a bond and the need, either way", () => {
    expect(measure(bond, { neededBy: "2031-06-24" }).maturity_gap).toEqual({ value: "6" });
    expect(measure(bond, { neededBy: "2030-04-24" }).maturity_gap).toEqual({ value: "8" });
    expect(measure(fund).maturity_gap).toEqual({ gap: "missing_facts" });
  });

  it("counts the days until the money is back", () => {
    const days = (liquidity: Candidate["facts"]["liquidity"], maturityDate: string | null = null) => measure({ ...bond, facts: { ...bond.facts, liquidity, maturityDate } }).days_to_cash;
    expect(days({ access: "daily", settlementDays: 2, lockUpMonths: 0 })).toEqual({ value: "2" });
    expect(days({ access: "daily", settlementDays: 2, lockUpMonths: 1 })).toEqual({ value: "33" });
    expect(days({ access: "periodic", settlementDays: 2, lockUpMonths: 0 })).toEqual({ value: "92" });
    expect(days({ access: "at_maturity", settlementDays: 0, lockUpMonths: 0 }, "2027-12-24")).toEqual({ value: "365" });
    expect(days({ access: "at_maturity", settlementDays: 0, lockUpMonths: 0 })).toEqual({ gap: "missing_facts" });
    expect(days(null)).toEqual({ gap: "missing_facts" });
  });

  it("measures what is already held of the same thing", () => {
    const share: Candidate = { ...fund, id: "share", assetClass: "equity", issuer: "PT Contoh", facts: { ...fund.facts, category: "Keuangan" } };
    const positions = [
      position({ instrumentId: "share", assetClass: "equity", issuer: "pt  contoh", category: "keuangan", valueMinor: rupiah(1_000_000) }),
      position({ instrumentId: "debt", assetClass: "corporate_bond", issuer: "PT Contoh", category: "Keuangan", valueMinor: rupiah(500_000) }),
      position({ instrumentId: "peer", assetClass: "equity", issuer: "PT Lain", category: "Keuangan", valueMinor: rupiah(700_000) }),
      position({ instrumentId: "fund", assetClass: "equity_fund", issuer: "PT Contoh", category: "Saham", valueMinor: rupiah(2_000_000) }),
    ];
    expect(measure(share, { positions })).toMatchObject({ instrument_share: { value: "10" }, issuer_share: { value: "15" }, category_share: { value: "17" } });
    expect(measure({ ...fund, issuer: "PT Contoh" }, { positions })).toMatchObject({ instrument_share: { value: "20" }, issuer_share: { value: "20" }, category_share: { value: "20" } });
    expect(measure({ ...fund, issuer: null })).toMatchObject({ instrument_share: { value: "0" }, issuer_share: { gap: "missing_facts" } });
    expect(measure(fund, { portfolioValueMinor: 0n }).instrument_share).toEqual({ value: "0" });
  });

  it("takes both fees for the amount that will be invested", () => {
    const fees = { buy: { percent: "0.15", fixed: "0", minimum: "0" }, sell: { percent: "0.25", fixed: "5000", minimum: "0" } };
    expect(measure({ ...fund, facts: { ...fund.facts, fees } }).round_trip_cost).toEqual({ value: "0.9" });
    expect(measure({ ...fund, facts: { ...fund.facts, fees } }, { investableCashMinor: rupiah(10_000_000) }).round_trip_cost).toEqual({ value: "0.45" });
    expect(measure({ ...fund, facts: { ...fund.facts, fees: null } }).round_trip_cost).toEqual({ gap: "missing_facts" });
    expect(measure(fund, { investableCashMinor: 0n }).round_trip_cost).toEqual({ gap: "depends_on_amount" });
  });
});

describe("findPolicyProblems", () => {
  const fundRules = V1.measures.equity_fund!;
  const withFund = (changes: Partial<typeof fundRules>): RecommendationPolicy => ({ ...V1, measures: { ...V1.measures, equity_fund: { ...fundRules, ...changes } } });

  it("accepts the first version", () => {
    expect(findPolicyProblems(V1)).toEqual([]);
  });

  it.each<[string, RecommendationPolicy, RegExp]>([
    ["weights that add up to 99", { ...V1, weights: { ...V1.weights, quality: 14 } }, /add up to 100/u],
    ["weights that add up to 101", { ...V1, weights: { ...V1.weights, quality: 16 } }, /add up to 100/u],
    ["a negative weight", { ...V1, weights: { ...V1.weights, quality: -15, goalFit: 55 } }, /whole percentage/u],
    ["half a percent", { ...V1, weights: { ...V1.weights, quality: 14.5, goalFit: 25.5 } }, /whole percentage/u],
    ["measures that do not add up", withFund({ costEfficiency: fundRules.costEfficiency.slice(1) }), /equity_fund\.costEfficiency add up/u],
    ["an enabled kind without measures", { ...V1, measures: { equity_fund: fundRules } }, /equity is enabled but has no measures/u],
    ["a measure that counts twice", withFund({ costEfficiency: [{ measure: "volatility_3y", weight: 100, worst: "5", best: "0" }] }), /more than once/u],
    ["a line without a slope", withFund({ costEfficiency: [{ measure: "annual_cost", weight: 100, worst: "5", best: "5.0" }] }), /annual_cost of equity_fund differ/u],
    ["past returns that weigh too much", withFund({ quality: [{ measure: "return_3y", weight: 70, worst: "0", best: "10" }, { measure: "max_drawdown_3y", weight: 30, worst: "-50", best: "0" }] }), /past returns decide more than 10/u],
    ["confidence the wrong way round", { ...V1, confidence: { medium: 85, high: 60 } }, /confidence/u],
    ["a name of nothing", { ...V1, version: " " }, /version/u],
    ["a limit above 100", { ...V1, exposureLimits: { ...V1.exposureLimits, maxIssuerExposure: "101" } }, /exposure/u],
    ["a price that may be −1 days old", { ...V1, eligibility: { ...V1.eligibility, priceMaxAgeDays: { ...V1.eligibility.priceMaxAgeDays, equity: -1 } } }, /priceMaxAgeDays/u],
    ["part of a month", { ...V1, eligibility: { ...V1.eligibility, emergencyFundFloorMonths: 0.5 } }, /emergencyFundFloorMonths/u],
    ["knowledge above 100", { ...V1, eligibility: { ...V1.eligibility, singleCompanyKnowledge: 101 } }, /singleCompanyKnowledge/u],
    ["part of a day", { ...V1, periodicAccessDays: 1.5 }, /periodicAccessDays/u],
  ])("refuses %s", (_name, policy, problem) => {
    expect(findPolicyProblems(policy).join("\n")).toMatch(problem);
    expect(() => score([entry()], context(), policy)).toThrow(problem);
  });

  it("starts from the settings that apply to everybody", () => {
    expect(V1.exposureLimits).toEqual({ maxAssetClassExposure: DEFAULT_SETTINGS.maxAssetClassExposure, maxIssuerExposure: DEFAULT_SETTINGS.maxIssuerExposure });
    expect(V1.eligibility).toBe(DEFAULT_ELIGIBILITY_POLICY);
  });
});

describe("docs/scoring.md", () => {
  const document = readFileSync(new URL("../../../../docs/scoring.md", import.meta.url), "utf8");
  const section = (heading: string, from = document) => (from.split(new RegExp(`^#{2,3} ${heading}$`, "m"))[1] ?? "").split(/^#{2,3} /m)[0]!;
  const rows = (heading: string) => section(heading).split("\n").filter((line) => line.startsWith("| `")).map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim().replaceAll("`", "").replace("−", "-")));

  it("states the weights", () => {
    expect(rows("Bobot").map(([component, weight]) => [component, weight])).toEqual(SCORE_COMPONENTS.map((component) => [component, `${V1.weights[component]}%`]));
  });

  it("states every measure of every kind", () => {
    for (const [kind, rules] of Object.entries(V1.measures)) {
      expect(rows(`\`${kind}\``), kind).toEqual(SCORE_COMPONENTS.flatMap((component) => rules[component].map(({ measure, weight, worst, best }) => [component, measure, `${weight}%`, worst, best])));
    }
  });

  it("explains every measure that is worked out for the user", () => {
    expect(rows("Ukuran yang dihitung untukmu").map(([measure]) => measure)).toEqual(Object.keys(PERSONAL_MEASURES));
    for (const measure of Object.values(V1.measures).flatMap((rules) => SCORE_COMPONENTS.flatMap((component) => rules[component].map((rule) => rule.measure)))) {
      expect(measure in PERSONAL_MEASURES || measure in METRIC_UNITS, measure).toBe(true);
    }
  });

  it("states the limits", () => {
    expect(document).toContain(`paling banyak ${MAX_PAST_RETURN_POINTS} poin`);
    expect(document).toContain(`minimal ${V1.confidence.high}%`);
    expect(document).toContain(`minimal ${V1.confidence.medium}%`);
    expect(document).toContain(`${V1.periodicAccessDays} hari`);
  });
});
