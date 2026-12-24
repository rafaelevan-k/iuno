import { describe, expect, it } from "vitest";

import { addDays, addMonths } from "../internal/calendar.js";
import {
  changeBetween,
  calculateBondFigures,
  calculateExcessReturns,
  calculateMetrics,
  calculatePositiveMonths,
  calculatePriceMetrics,
  formatMetricValue,
  readHistory,
  type BondTerms,
  type Metric,
  type MetricFacts,
  type MetricInput,
  type PricePoint,
} from "./index.js";

const END = "2026-12-22";
const point = (date: string, unitPrice: number): PricePoint => ({ date, unitPrice: BigInt(Math.round(unitPrice * 1e8)) });
const weekly = (weeks: number, price: (week: number) => number, end = END) =>
  Array.from({ length: weeks + 1 }, (_, week) => point(addDays(end, -7 * (weeks - week)), price(week)));
const find = (metrics: readonly Metric[], type: string) => {
  const metric = metrics.find((candidate) => candidate.type === type);
  if (metric === undefined) throw new Error(`${type} is missing`);
  return metric;
};
const valueOf = (metrics: readonly Metric[], type: string) => {
  const metric = find(metrics, type);
  return "gap" in metric ? metric.gap.code : Number(metric.value);
};

// The numbers marked "reference" come from a separate Python script: the standard
// `statistics` module for prices, and closed-form annuities solved with Newton's
// method in 50-digit decimals for bonds. See docs/formulas.md.
const WAVES = weekly(170, (week) => Number((1000 + 2 * week + 25 * Math.sin(week) + (week % 5 === 0 ? 8 : 0)).toFixed(4)));

const priceMetrics = (points: readonly PricePoint[], through?: string) => calculatePriceMetrics(readHistory(points, through));
const positiveMonths = (points: readonly PricePoint[], through?: string) => calculatePositiveMonths(readHistory(points, through));
const excessReturns = (points: readonly PricePoint[], benchmark: Parameters<typeof calculateExcessReturns>[1]) => calculateExcessReturns(readHistory(points), benchmark);

describe("price metrics", () => {
  it("match the reference", () => {
    const metrics = priceMetrics(WAVES);
    expect(find(metrics, "return_1y")).toMatchObject({ value: "11.3103", from: "2025-12-16", asOf: END });
    expect(find(metrics, "return_3y")).toMatchObject({ value: "9.3582", from: "2023-12-19", asOf: END });
    expect(find(metrics, "volatility_1y")).toMatchObject({ value: "10.1895" });
    expect(find(metrics, "volatility_3y")).toMatchObject({ value: "11.0041" });
    expect(find(metrics, "max_drawdown_1y")).toMatchObject({ value: "-3.9211" });
    expect(find(metrics, "max_drawdown_3y")).toMatchObject({ value: "-4.2938" });
    expect(positiveMonths(WAVES)).toMatchObject({ value: "52.7778", from: "2023-11-28", asOf: "2026-11-24" });
  });

  it("count a return per year over the real number of days", () => {
    // 21% in two years of 730 days, with one price a year: 1.1 ^ (365.2425 / 365) a year.
    const metrics = priceMetrics([point("2023-12-22", 1000), point("2025-12-22", 1000), point(END, 1100)]);
    expect(valueOf(metrics, "return_1y")).toBeCloseTo(10.007, 3);
    expect(valueOf(metrics, "return_3y")).toBeCloseTo((1.1 ** (365.2425 / 1096) - 1) * 100, 4);
  });

  it("do not move for a steady price, and never show less than nothing lost", () => {
    const metrics = priceMetrics(weekly(60, () => 1500));
    expect(["return_1y", "volatility_1y", "max_drawdown_1y"].map((type) => valueOf(metrics, type))).toEqual([0, 0, 0]);
    expect(valueOf(priceMetrics(weekly(60, (week) => 1000 + week)), "max_drawdown_1y")).toBe(0);
  });

  it("count the fall from the highest price before it", () => {
    const prices = weekly(60, (week) => ({ 20: 2000, 30: 1500, 40: 1800, 50: 1200 })[week] ?? 1600);
    // 2000 -> 1200, although 1800 was in between.
    expect(valueOf(priceMetrics(prices), "max_drawdown_1y")).toBe(-40);
  });

  it("say what is missing instead of guessing", () => {
    expect(priceMetrics([]).every((metric) => "gap" in metric && metric.gap.code === "no_price")).toBe(true);
    const short = priceMetrics(weekly(51, () => 1500));
    expect(find(short, "return_1y")).toEqual({ type: "return_1y", gap: { code: "short_history", neededFrom: "2025-12-22", firstPriceOn: "2025-12-30" } });
    expect(find(priceMetrics(WAVES), "return_5y")).toMatchObject({ gap: { code: "short_history", neededFrom: "2021-12-22" } });
    // There are prices, but the nearest one is weeks away from the day the period starts.
    expect(find(priceMetrics([point("2025-11-30", 1000), ...weekly(40, () => 1500)]), "return_1y")).toMatchObject({ gap: { code: "sparse_prices" } });
  });

  it("need a price in nine of ten weeks for the ups and downs, but not for the return", () => {
    const without = (weeks: number[]) => priceMetrics(weekly(60, (week) => 1000 + week).filter((_, week) => !weeks.includes(week)));
    expect(valueOf(without([20, 25, 30, 35, 40]), "volatility_1y")).toBeTypeOf("number");
    const sparse = without([20, 25, 30, 35, 40, 45]);
    expect(find(sparse, "volatility_1y")).toMatchObject({ gap: { code: "sparse_prices" } });
    expect(find(sparse, "max_drawdown_1y")).toMatchObject({ gap: { code: "sparse_prices" } });
    expect(valueOf(sparse, "return_1y")).toBeTypeOf("number");
  });

  it("need a price in every month for the share of positive months", () => {
    const monthly = (skip?: string) => Array.from({ length: 40 }, (_, back) => addMonths("2026-12-15", back - 39)).filter((date) => !date.startsWith(skip ?? "none"))
      .map((date, index) => point(date, 1000 + index));
    expect(positiveMonths(monthly())).toMatchObject({ value: "100", from: "2023-11-15", asOf: "2026-11-15" });
    expect(positiveMonths(monthly("2025-04"))).toMatchObject({ gap: { code: "sparse_prices" } });
    expect(positiveMonths(monthly().slice(3))).toMatchObject({ gap: { code: "short_history", neededFrom: "2023-11-01", firstPriceOn: "2023-12-15" } });
    expect(positiveMonths([])).toMatchObject({ gap: { code: "no_price" } });
  });

  it("compare with a benchmark over the same days", () => {
    const fund = [point("2025-12-20", 1000), point(END, 1120)];
    const index = [point("2025-12-19", 7000), point("2026-06-01", 1), point("2026-12-21", 7350), point("2026-12-23", 9999)];
    // (1.12 - 1.05) in 367 days, each a year.
    const expected = (1.12 ** (365.2425 / 367) - 1.05 ** (365.2425 / 367)) * 100;
    expect(valueOf(excessReturns(fund, index), "excess_return_1y")).toBeCloseTo(expected, 4);
    expect(find(excessReturns(fund, { code: "unknown_benchmark" }), "excess_return_1y")).toMatchObject({ gap: { code: "unknown_benchmark" } });
    expect(find(excessReturns(fund, []), "excess_return_1y")).toMatchObject({ gap: { code: "no_price" } });
    expect(find(excessReturns(fund, [point("2026-01-01", 7000)]), "excess_return_1y")).toMatchObject({ gap: { code: "short_history" } });
    expect(find(excessReturns(fund, [point("2025-12-19", 7000)]), "excess_return_1y")).toMatchObject({ gap: { code: "sparse_prices" } });
  });

  it("end on a chosen day, so that instruments can be compared", () => {
    const later = [...WAVES, point("2026-12-29", 9_999)];
    expect(priceMetrics(later, END)).toEqual(priceMetrics(WAVES));
    expect(positiveMonths(later, END)).toEqual(positiveMonths(WAVES));

    // The last price is from the 22nd, but every period ends on the 28th.
    const steady = weekly(60, (week) => 1000 + week);
    const metrics = priceMetrics(steady, "2026-12-28");
    expect(find(metrics, "return_1y")).toMatchObject({ from: "2025-12-23", asOf: END });
    expect(find(priceMetrics(weekly(180, () => 1500, "2026-11-28"), "2026-12-02"), "volatility_1y")).toMatchObject({ value: "0", asOf: "2026-11-28" });
    // December counts as the month that is not over, although the last price is from November.
    expect(positiveMonths(weekly(180, (week) => 1000 + week, "2026-11-28"), "2026-12-02")).toMatchObject({ value: "100", asOf: "2026-11-28" });

    expect(find(priceMetrics(steady, "2027-01-01"), "return_1y")).toHaveProperty("value");
    expect(find(priceMetrics(steady, "2027-01-02"), "return_1y")).toEqual({ type: "return_1y", gap: { code: "sparse_prices", neededFrom: END } });
    expect(find(priceMetrics([point(END, 1000)], "2026-12-01"), "return_1y")).toEqual({ type: "return_1y", gap: { code: "short_history", neededFrom: "2026-12-01", firstPriceOn: END } });
  });

  it("tell the change between two days, when both have a price close to them", () => {
    const points = [point("2026-11-01", 1000), point("2026-11-20", 1250), point("2026-12-10", 1000)];
    expect(changeBetween(points, "2026-11-01", "2026-11-20")).toBeCloseTo(25, 10);
    // The last price before the day counts for ten days.
    expect(changeBetween(points, "2026-11-11", "2026-12-20")).toBeCloseTo(0, 10);
    expect(changeBetween(points, "2026-11-30", "2026-12-10")).toBeCloseTo(-20, 10);
    expect(changeBetween(points, "2026-11-12", "2026-12-10")).toBeNull();
    expect(changeBetween(points, "2026-11-01", "2026-12-21")).toBeNull();
    expect(changeBetween(points, "2026-10-31", "2026-11-20")).toBeNull();
    expect(changeBetween([], "2026-11-01", "2026-11-20")).toBeNull();
  });

  it("keep the inputs, so another price gives other inputs", () => {
    const [before, after] = [WAVES, [...WAVES.slice(0, -10), point(WAVES.at(-10)!.date, 999), ...WAVES.slice(-9)]].map((points) => priceMetrics(points));
    const inputs = (metrics: readonly Metric[], type: string) => { const metric = find(metrics, type); return "gap" in metric ? null : metric.inputs; };
    expect(inputs(after!, "volatility_1y")).not.toEqual(inputs(before!, "volatility_1y"));
    // A price in the middle does not change a return.
    expect(inputs(after!, "return_1y")).toEqual(inputs(before!, "return_1y"));
  });
});

describe("bond figures", () => {
  const monthly: BondTerms = { couponPercent: 6.25, couponsPerYear: 12, maturityDate: "2029-10-15" };

  it.each([
    ["monthly coupons below par", monthly, 98.5, END, 0.06837285572867523, 2.58292158428011, -0.02532692062677602],
    ["half-yearly coupons above par", { couponPercent: 7.125, couponsPerYear: 2, maturityDate: "2036-06-15" }, 103.2, END, 0.0666397536164294, 7.085260785123895, -0.06568768760567244],
  ] as const)("match the reference for %s", (_name, terms, price, settledOn, annualYield, duration, effect) => {
    const figures = calculateBondFigures(terms, price, settledOn)!;
    expect(figures.yieldToMaturity).toBeCloseTo(annualYield, 10);
    expect(figures.durationYears).toBeCloseTo(duration, 8);
    expect(figures.rateRiseEffect).toBeCloseTo(effect, 10);
  });

  it("match the examples in the Excel documentation of YIELD and DURATION", () => {
    // YIELD: 5.75% until 15 November 2016, bought on 15 February 2008 for 95.04287, yields 6.5%.
    // That example counts months of 30 days, hence one digit less.
    expect(calculateBondFigures({ couponPercent: 5.75, couponsPerYear: 2, maturityDate: "2016-11-15" }, 95.04287, "2008-02-15")!.yieldToMaturity).toBeCloseTo(0.065, 4);
    // DURATION: 8% until 1 January 2048, bought on 1 July 2018 to yield 9%, lasts 10.9191453 years.
    const figures = calculateBondFigures({ couponPercent: 8, couponsPerYear: 2, maturityDate: "2048-01-01" }, 89.71663348503748, "2018-07-01")!;
    expect(figures.yieldToMaturity).toBeCloseTo(0.09, 10);
    expect(figures.durationYears).toBeCloseTo(10.9191453, 7);
  });

  it("count simple interest in the last coupon period", () => {
    // By hand: ((100 + 3) / (99.5 + 3 x 82/182) - 1) x 2 / (100/182)
    const terms: BondTerms = { couponPercent: 6, couponsPerYear: 2, maturityDate: "2027-04-01" };
    expect(calculateBondFigures(terms, 99.5, "2026-12-22")!.yieldToMaturity).toBeCloseTo(0.07753963497684555, 10);
  });

  it("yield the coupon at par on any coupon date, whatever the terms", () => {
    // A fixed series, so a failure can be repeated.
    let seed = 7;
    const random = () => { seed = (seed * 48_271) % 2_147_483_647; return seed / 2_147_483_647; };
    for (let round = 0; round < 500; round += 1) {
      const couponsPerYear = ([1, 2, 4, 12] as const)[Math.floor(random() * 4)]!;
      const maturityDate = addDays("2027-01-01", Math.floor(random() * 10_000));
      const couponPercent = Math.round(random() * 1_500) / 100;
      const settledOn = addMonths(maturityDate, -(12 / couponsPerYear) * (1 + Math.floor(random() * 40)));
      const terms = { couponPercent, couponsPerYear, maturityDate };
      const atPar = calculateBondFigures(terms, 100, settledOn)!;
      expect(atPar.yieldToMaturity * 100, JSON.stringify({ terms, settledOn })).toBeCloseTo(couponPercent, 8);
      // Cheaper always yields more, and a rise in rates always costs money.
      expect(calculateBondFigures(terms, 95, settledOn)!.yieldToMaturity).toBeGreaterThan(atPar.yieldToMaturity);
      expect(atPar.rateRiseEffect).toBeLessThan(0);
    }
  });

  it("have no answer for a price that no sensible yield explains", () => {
    expect(calculateBondFigures(monthly, 1, END)).toBeNull();
    expect(calculateBondFigures(monthly, 100_000, END)).toBeNull();
    expect(() => calculateBondFigures(monthly, 0, END)).toThrow(RangeError);
    expect(() => calculateBondFigures(monthly, 100, "2029-10-15")).toThrow(RangeError);
  });
});

describe("metrics per asset class", () => {
  const free = { percent: "0", fixed: "0", minimum: "0" };
  const NOTHING: MetricFacts = { fees: null, couponRate: null, couponsPerYear: null, maturityDate: null, faceValue: null, verifiedOn: null };
  const BOND: MetricFacts = { fees: null, couponRate: "6.25", couponsPerYear: 12, maturityDate: "2029-10-15", faceValue: "1000000", verifiedOn: "2026-12-20" };
  const calculate = (input: Partial<MetricInput>) => calculateMetrics({ assetClass: "government_bond", prices: [point(END, 985_000)], benchmark: { code: "unknown_benchmark" }, facts: BOND, matured: false, ...input });
  const gaps = (metrics: readonly Metric[]) => Object.fromEntries(metrics.flatMap((metric) => "gap" in metric ? [[metric.type, metric.gap]] : []));

  it("turns the price of a unit into a percentage of its principal", () => {
    const metrics = calculate({});
    expect(find(metrics, "yield_to_maturity")).toMatchObject({ value: "6.8373", from: null, asOf: END });
    expect(find(metrics, "duration")).toMatchObject({ value: "2.5829" });
    expect(find(metrics, "rate_rise_effect")).toMatchObject({ value: "-2.5327" });
    // 6.25 / 98.5
    expect(find(metrics, "current_yield")).toMatchObject({ value: "6.3452" });
  });

  it("values a bond on a chosen day", () => {
    const prices = [point("2026-11-20", 985_000), point(END, 1_010_000)];
    expect(find(calculate({ prices, through: "2026-11-25" }), "current_yield")).toMatchObject({ value: "6.3452", asOf: "2026-11-20" });
    expect(gaps(calculate({ prices, through: "2026-12-10" }))).toMatchObject({ current_yield: { code: "sparse_prices" }, yield_to_maturity: { code: "sparse_prices", neededFrom: "2026-11-20" } });
  });

  it("names every fact that is missing", () => {
    expect(gaps(calculate({ facts: NOTHING }))).toEqual({
      current_yield: { code: "missing_facts", facts: ["couponRate", "faceValue"] },
      yield_to_maturity: { code: "missing_facts", facts: ["couponRate", "couponsPerYear", "maturityDate", "faceValue"] },
      duration: { code: "missing_facts", facts: ["couponRate", "couponsPerYear", "maturityDate", "faceValue"] },
      rate_rise_effect: { code: "missing_facts", facts: ["couponRate", "couponsPerYear", "maturityDate", "faceValue"] },
      trading_cost: { code: "missing_facts", facts: ["fees"] },
    });
    expect(valueOf(calculate({ facts: { ...BOND, couponsPerYear: null } }), "current_yield")).toBe(6.3452);
  });

  it("has no yield without a price, after maturity, or for an impossible price", () => {
    expect(gaps(calculate({ prices: [] })).yield_to_maturity).toEqual({ code: "no_price" });
    expect(gaps(calculate({ matured: true })).current_yield).toEqual({ code: "matured" });
    expect(gaps(calculate({ prices: [point("2029-10-15", 985_000)] })).yield_to_maturity).toEqual({ code: "matured" });
    // Somebody recorded the price in percent.
    expect(gaps(calculate({ prices: [point(END, 98.5)] })).yield_to_maturity).toEqual({ code: "not_calculable" });
  });

  it("adds up what buying and selling cost, but only when it does not depend on the amount", () => {
    const fees = { buy: { ...free, percent: "0.15" }, sell: { ...free, percent: "0.25" }, annualPercent: "2.5" };
    const fund = (facts: Partial<MetricFacts>) => calculate({ assetClass: "equity_fund", facts: { ...NOTHING, verifiedOn: "2026-12-20", ...facts } });
    expect(find(fund({ fees }), "trading_cost")).toMatchObject({ value: "0.4", asOf: "2026-12-20" });
    expect(find(fund({ fees }), "annual_cost")).toMatchObject({ value: "2.5" });
    expect(gaps(fund({ fees: { ...fees, annualPercent: null } })).annual_cost).toEqual({ code: "missing_facts", facts: ["annualPercent"] });
    expect(gaps(fund({ fees: { ...fees, sell: { ...free, minimum: "10000" } } })).trading_cost).toEqual({ code: "depends_on_amount" });
  });

  it("only has what suits the class, and says that company figures have no source", () => {
    const types = (assetClass: MetricInput["assetClass"]) => calculate({ assetClass }).map(({ type }) => type);
    expect(types("cash")).toEqual([]);
    expect(types("equity_fund")).toContain("excess_return_3y");
    expect(types("equity_fund")).not.toContain("yield_to_maturity");
    expect(types("corporate_bond")).toEqual(["current_yield", "yield_to_maturity", "duration", "rate_rise_effect", "trading_cost"]);
    expect(gaps(calculate({ assetClass: "equity" }))).toMatchObject({ price_to_earnings: { code: "no_source" }, debt_to_equity: { code: "no_source" }, return_1y: { code: "short_history" } });
  });
});

it("writes numbers without noise", () => {
  expect([0.1 + 0.2, -0.00001, 5, 1234.56789, -2.5].map(formatMetricValue)).toEqual(["0.3", "0", "5", "1234.5679", "-2.5"]);
  expect(() => formatMetricValue(Number.NaN)).toThrow(RangeError);
});
