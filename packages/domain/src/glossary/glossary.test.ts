import { describe, expect, it } from "vitest";

import { PRICE_BUFFER_PERCENT } from "../allocation/rules.js";
import { calculatePortfolioPerformance } from "../analytics/index.js";
import { evaluateCashBufferGate } from "../gates/index.js";
import { requiredMonthlyContribution } from "../goals/index.js";
import { addDays, addMonths } from "../internal/calendar.js";
import { calculateMetrics, type MetricFacts, type MetricInput, type MetricType, type PricePoint } from "../metrics/index.js";
import { assessDrift, calculateAllocationDrift, calculateHoldingsCostBasis, QUANTITY_SCALE, type PortfolioTransaction } from "../portfolio/index.js";
import { GLOSSARY, searchGlossary, TERM_CATEGORIES, type TermId } from "./index.js";

const find = (id: TermId) => GLOSSARY.find((term) => term.id === id)!;
const textOf = ({ meaning, example, misunderstanding }: (typeof GLOSSARY)[number]) => [meaning, example, misunderstanding].join(" ");

describe("the glossary", () => {
  it("explains at least 40 terms, each with an example in rupiah and what people get wrong", () => {
    expect(GLOSSARY.length).toBeGreaterThanOrEqual(40);
    for (const term of GLOSSARY) {
      expect(term.example, term.id).toMatch(/Rp\d/);
      for (const text of [term.meaning, term.example, term.misunderstanding]) {
        expect(text, term.id).toMatch(/^[\p{Lu}\p{N}“].*[.]$/u);
        // It has to be read on a phone, in passing.
        expect(text.length, term.id).toBeLessThanOrEqual(260);
      }
      expect(term.id).toMatch(/^[a-z]+(-[a-z]+)*$/);
    }
  });

  it("gives no name to two terms", () => {
    const names = GLOSSARY.flatMap(({ term, aliases }) => [term, ...aliases]).map((name) => name.toLowerCase());
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
  });

  it("keeps each category together, and uses all of them", () => {
    const categories = GLOSSARY.map(({ category }) => category);
    expect(categories.filter((category, index) => category !== categories[index - 1])).toEqual(Object.keys(TERM_CATEGORIES));
  });

  it("teaches without telling what to buy or promising anything", () => {
    const advice = /\b(?:belilah|juallah|sebaiknya (?:kamu )?(?:beli|jual|membeli|menjual|pilih)|cocok untukmu|(?:produk|reksa dana|saham|obligasi) terbaik|direkomendasikan|pasti (?:untung|naik|aman)|bebas risiko|dijamin untung)\b/i;
    for (const term of GLOSSARY) expect(textOf(term).replace("bukan berarti pasti untung", ""), term.id).not.toMatch(advice);
  });
});

describe("searching", () => {
  const found = (search: string) => searchGlossary(search).map(({ id }) => id);

  it("finds a term by its name, another name, or a word in the explanation", () => {
    expect(found("volatil")[0]).toBe("volatility");
    expect(found("drawdown")).toEqual(["max-drawdown"]);
    expect(found("bank kustodian")).toEqual(["investment-manager"]);
  });

  it("puts names before mentions", () => {
    const ids = found("saham");
    expect(ids.slice(0, 3)).toEqual(expect.arrayContaining(["stock", "corporate-action"]));
    expect(ids.indexOf("equity-fund")).toBeLessThan(ids.indexOf("lot"));
  });

  it("does not find a word in the middle of another", () => {
    expect(found("bunga")).not.toContain("stock-index");
    expect(found("bunga")).toEqual(expect.arrayContaining(["compounding", "rate-rise-effect", "policy-rate"]));
  });

  it("does not care about capitals, hyphens, or spaces around it", () => {
    expect(found("  bi rate ")[0]).toBe("policy-rate");
    expect(found("LOCK UP")[0]).toBe("lock-up");
  });

  it("shows everything for an empty search, and nothing for what is unknown", () => {
    expect(searchGlossary("  ")).toBe(GLOSSARY);
    expect(found("staking")).toEqual([]);
  });
});

const rp = (amount: number) => BigInt(amount) * 100n;
const number = (value: number, digits = 0) => new Intl.NumberFormat("id-ID", { maximumFractionDigits: digits }).format(value);
const rupiah = (minor: bigint) => `Rp${number(Number(minor / 100n))}`;

const END = "2026-12-22";
const price = (date: string, amount: number): PricePoint => ({ date, unitPrice: BigInt(Math.round(amount * 1e8)) });
const FACTS: MetricFacts = {
  fees: { buy: { percent: "0.15", fixed: "0", minimum: "0" }, sell: { percent: "0.25", fixed: "0", minimum: "0" }, annualPercent: "2" },
  couponRate: "6", couponsPerYear: 2, maturityDate: null, faceValue: "1000000", verifiedOn: END,
};
const measure = (type: MetricType, input: Pick<MetricInput, "assetClass" | "prices"> & Partial<MetricInput>) => {
  const metric = calculateMetrics({ benchmark: { code: "no_price" }, facts: FACTS, matured: false, ...input }).find((candidate) => candidate.type === type);
  if (metric === undefined || "gap" in metric) throw new Error(`${type} has no value`);
  return Number(metric.value);
};
const fund = (type: MetricType, prices: readonly PricePoint[], benchmark: MetricInput["benchmark"] = { code: "no_price" }) => measure(type, { assetClass: "equity_fund", prices, benchmark });
const bond = (type: MetricType, amount: number, yearsLeft: number) => measure(type, { assetClass: "government_bond", prices: [price(END, amount)], facts: { ...FACTS, maturityDate: addMonths(END, 12 * yearsLeft) } });

const trade = (id: string, side: "buy" | "sell", units: number, gross: number, fee = 0): PortfolioTransaction =>
  ({ id, instrumentId: "one", side, quantityMicros: BigInt(units) * QUANTITY_SCALE, grossMinor: rp(gross), feeMinor: rp(fee), occurredAt: `2026-0${id}-01T00:00:00Z` });
const holdingAfter = (...transactions: PortfolioTransaction[]) => calculateHoldingsCostBasis(transactions)[0]!;

/** What Iuno works out for the amounts in an example has to be what the example says. */
describe("the examples agree with the formulas", () => {
  const says = (id: TermId, ...figures: string[]) => { for (const figure of figures) expect(find(id).example, id).toContain(figure); };

  it("for returns", () => {
    says("annualized-return", `${number(fund("return_3y", [price("2023-12-22", 10_000_000), price(END, 13_310_000)]), 1)}% per tahun`);
    const [grown, compared] = [8, 6].map((percent) => [price("2025-12-22", 100), price(END, 100 + percent)]);
    says("excess-return", `${number(fund("excess_return_1y", grown!, compared!), 1)} poin persentase`);
    // 38 months, of which every fourth one went down.
    const months = Array.from({ length: 38 }, (_, month) => month).reduce<number[]>((all, month) => [...all, (all.at(-1) ?? 1000) + (month % 4 === 0 ? -40 : 10)], []);
    says("positive-months", `${number(fund("positive_months_3y", months.map((amount, month) => price(addMonths("2023-11-15", month), amount))))}%`);
  });

  it("for a portfolio that got a deposit", () => {
    const { totalReturn } = calculatePortfolioPerformance({ date: "2026-01-01", valueMinor: rp(10_000_000) }, [{ date: "2026-01-02", valueMinor: rp(11_500_000), depositsMinor: rp(2_000_000), withdrawalsMinor: 0n }]);
    expect(totalReturn).toBeLessThan(0);
    expect(find("return").misunderstanding).toContain("menyetor Rp2.000.000 dan nilainya hanya naik Rp1.500.000, investasimu rugi Rp500.000");
  });

  it("for falls", () => {
    // Up for 20 weeks, then down for the rest of a year.
    const path = Array.from({ length: 54 }, (_, week) => price(addDays(END, -7 * (53 - week)), week <= 20 ? 10_000_000 + week * 100_000 : 12_000_000 - (week - 20) * (3_000_000 / 33)));
    says("max-drawdown", `${number(-fund("max_drawdown_1y", path))}%`);
  });

  it("for bonds", () => {
    says("yield-to-maturity", `sekitar ${number(bond("yield_to_maturity", 950_000, 3), 1)}%`);
    says("current-yield", `sekitar ${number(bond("current_yield", 950_000, 3), 2)}%`);
    says("rate-rise-effect", `sekitar ${number(-bond("rate_rise_effect", 1_000_000, 5), 1)}%`);
    expect(bond("yield_to_maturity", 1_000_000, 5)).toBeCloseTo(6);
    expect(bond("duration", 1_000_000, 5)).toBeLessThan(5);
    // Above the principal, the current yield promises more than the bond yields.
    expect(bond("current_yield", 1_050_000, 3)).toBeGreaterThan(bond("yield_to_maturity", 1_050_000, 3));
  });

  it("for costs", () => {
    says("trading-cost", `${number(measure("trading_cost", { assetClass: "equity", prices: [] }), 2)}%`);
    says("management-fee", `Biaya ${number(fund("annual_cost", []))}%`);
  });

  it("for what was bought and sold", () => {
    says("cost-basis", rupiah(holdingAfter(trade("1", "buy", 100, 1_000_000, 1_500)).costBasisMinor));
    const two = holdingAfter(trade("1", "buy", 100, 100_000), trade("2", "buy", 100, 120_000));
    says("average-cost", rupiah(two.averageUnitCostMicroMinor! / 1_000_000n));
    says("realized-gain", rupiah(holdingAfter(trade("1", "buy", 100, 500_000), trade("2", "sell", 100, 580_000, 2_000)).realizedPnlMinor));
    // The first units bought are the first ones sold.
    expect(holdingAfter(trade("1", "buy", 100, 100_000), trade("2", "buy", 100, 120_000), trade("3", "sell", 100, 130_000)).realizedPnlMinor).toBe(rp(30_000));
  });

  it("for goals and money that can be invested", () => {
    says("required-contribution", `${rupiah(requiredMonthlyContribution({ fundedMinor: rp(3_000_000), targetMinor: rp(12_000_000), months: 18 }))} sebulan`);
    const gate = { monthlyExpensesMinor: rp(1), emergencyFundCurrentMinor: rp(3), emergencyFundTargetMinor: rp(3), upcomingNeedMinor: 0n, committedPurchasesMinor: 0n, requiredCashBufferMinor: 0n };
    says("cash-buffer", rupiah(evaluateCashBufferGate({ ...gate, periodBudgetMinor: rp(2_000_000), confirmedFreeCashMinor: rp(9_000_000), committedPurchasesMinor: rp(500_000), requiredCashBufferMinor: rp(300_000) }).availableCashMinor));
    says("free-cash", rupiah(evaluateCashBufferGate({ ...gate, periodBudgetMinor: rp(9_000_000), confirmedFreeCashMinor: rp(3_000_000), upcomingNeedMinor: rp(1_000_000) }).availableCashMinor));
    says("price-reserve", rupiah((rp(1_000_000) * BigInt(PRICE_BUFFER_PERCENT.equity)) / 100n));
    expect(find("price-reserve").meaning).toContain(`${PRICE_BUFFER_PERCENT.equity}% untuk saham`);
  });

  it("for the target allocation", () => {
    const drift = calculateAllocationDrift({ valuesMinor: new Map([["equity", rp(4_800_000)], ["bond", rp(5_200_000)]]), goals: [{ targetMinor: rp(1), sharesBps: new Map([["equity", 4_000n], ["bond", 6_000n]]) }] });
    const { maxDriftBps, limitBps } = assessDrift(drift)!;
    says("allocation-drift", `${maxDriftBps / 100n} poin persentase`);
    expect(find("allocation-drift").meaning).toContain(`sampai ${limitBps / 100n} poin`);
  });
});
