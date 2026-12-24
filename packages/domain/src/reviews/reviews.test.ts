import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { PricePoint } from "../metrics/index.js";
import { checkProcess, measurePurchase, measureSale, PROCESS_CHECKS, REVIEW_RULES, scoreProcess, summarizeProcess, type DecisionFacts, type ProcessCheckType, type ProcessResult } from "./index.js";

const purchase = { side: "buy", date: "2026-03-10", instrumentId: "dana", riskLevel: 3, riskLimit: 3 } as const;
const sale = { ...purchase, side: "sell" } as const;
const month = { month: "2026-03", newMoneyMinor: 100n, budgetMinor: 100n };
const facts = (changes: Partial<DecisionFacts> = {}): DecisionFacts => ({ trades: [purchase], months: [month], reasonWrittenOn: "2026-03-10", pause: null, triggersChecked: true, ...changes });
const resultOf = (check: ProcessCheckType, changes: Partial<DecisionFacts>) => checkProcess(facts(changes)).find((finding) => finding.check === check);
const results = (changes: Partial<DecisionFacts> = {}) => Object.fromEntries(checkProcess(facts(changes)).map(({ check, result }) => [check, result]));
const checks = (...given: ProcessResult[]) => PROCESS_CHECKS.flatMap((check, index) => given[index] === undefined ? [] : [{ check, result: given[index] }]);

describe("checkProcess", () => {
  it("has an answer for everything, in a fixed order", () => {
    expect(checkProcess(facts()).map(({ check }) => check)).toEqual(PROCESS_CHECKS);
    expect(results()).toEqual({ budget: "met", risk: "met", thesis: "met", pause: "not_applicable", triggers: "met" });
  });

  it("allows a month to go a little over the budget", () => {
    expect(resultOf("budget", { months: [{ ...month, newMoneyMinor: 110n }] })).toEqual({ check: "budget", result: "met", month: "2026-03", newMoneyMinor: 110n, budgetMinor: 100n });
    expect(resultOf("budget", { months: [{ ...month, newMoneyMinor: 111n }] })).toMatchObject({ result: "not_met", newMoneyMinor: 111n });
    // Money that was taken out, or that had been saved before.
    expect(resultOf("budget", { months: [{ ...month, newMoneyMinor: -50n }] })).toMatchObject({ result: "met" });
    expect(resultOf("budget", { months: [{ ...month, newMoneyMinor: 1n, budgetMinor: 0n }] })).toMatchObject({ result: "not_met" });
  });

  it("does not guess a budget or a limit that nobody had written down", () => {
    const unknown = { month: "2026-04", newMoneyMinor: 1n, budgetMinor: null };
    expect(resultOf("budget", { months: [unknown] })).toEqual({ check: "budget", result: "unknown" });
    expect(resultOf("budget", { months: [month, unknown] })).toEqual({ check: "budget", result: "unknown" });
    // One that is over is enough to know.
    expect(resultOf("budget", { months: [unknown, { ...month, newMoneyMinor: 200n }] })).toMatchObject({ result: "not_met", month: "2026-03" });
    for (const missing of [{ riskLevel: null }, { riskLimit: null }]) {
      expect(resultOf("risk", { trades: [{ ...purchase, ...missing }] })).toEqual({ check: "risk", result: "unknown" });
      expect(resultOf("risk", { trades: [purchase, { ...purchase, ...missing }] })).toEqual({ check: "risk", result: "unknown" });
      expect(resultOf("risk", { trades: [{ ...purchase, ...missing }, { ...purchase, riskLevel: 4 }] })).toMatchObject({ result: "not_met" });
    }
  });

  it("names the purchase that is furthest above the risk limit", () => {
    const trades = [{ ...purchase, riskLevel: 4 }, { ...purchase, instrumentId: "saham", riskLevel: 5 }, purchase];
    expect(resultOf("risk", { trades })).toEqual({ check: "risk", result: "not_met", instrumentId: "saham", riskLevel: 5, riskLimit: 3 });
    expect(resultOf("risk", { trades: [{ ...purchase, riskLevel: 1 }, { ...purchase, instrumentId: "saham" }] })).toMatchObject({ result: "met", instrumentId: "saham" });
  });

  it("takes a reason that was written long after the trade for hindsight", () => {
    expect(resultOf("thesis", { reasonWrittenOn: "2025-01-01" })).toEqual({ check: "thesis", result: "met", writtenOn: "2025-01-01", daysLate: 0 });
    expect(resultOf("thesis", { reasonWrittenOn: "2026-03-13" })).toMatchObject({ result: "met", daysLate: 3 });
    expect(resultOf("thesis", { reasonWrittenOn: "2026-03-14" })).toMatchObject({ result: "not_met", daysLate: 4 });
    expect(resultOf("thesis", { reasonWrittenOn: null })).toEqual({ check: "thesis", result: "not_met", writtenOn: null });
  });

  it("only counts a pause that was asked for", () => {
    expect([null, "lifted", "waited", "skipped"].map((pause) => resultOf("pause", { pause: pause as DecisionFacts["pause"] })))
      .toMatchObject([{ result: "not_applicable", wasLifted: false }, { result: "not_applicable", wasLifted: true }, { result: "met" }, { result: "not_met" }]);
  });

  it("asks less of a sale, and nothing but the triggers of a decision without a trade", () => {
    expect(results({ trades: [sale], months: [] })).toEqual({ budget: "not_applicable", risk: "not_applicable", thesis: "met", pause: "not_applicable", triggers: "met" });
    expect(results({ trades: [], months: [], reasonWrittenOn: null, triggersChecked: null }))
      .toEqual({ budget: "not_applicable", risk: "not_applicable", thesis: "not_applicable", pause: "not_applicable", triggers: "unknown" });
    expect(resultOf("triggers", { triggersChecked: false })).toEqual({ check: "triggers", result: "not_met" });
  });
});

describe("scoreProcess", () => {
  it("leaves out what does not apply or is not known", () => {
    expect(scoreProcess(checks("met", "unknown", "met", "not_applicable", "not_met"))).toEqual({ met: 2, assessed: 3, percent: 67, level: "medium" });
  });

  it("says nothing on the basis of one answer", () => {
    expect(scoreProcess(checks("not_applicable", "not_applicable", "not_applicable", "not_applicable", "met"))).toBeNull();
    expect(scoreProcess([])).toBeNull();
  });

  it.each([
    [["met", "met", "met", "met", "not_met"], 80, "high"],
    [["met", "met", "met", "not_met"], 75, "medium"],
    [["met", "not_met"], 50, "medium"],
    [["met", "not_met", "not_met"], 33, "low"],
    [["not_met", "not_met"], 0, "low"],
  ] as const)("gives %j a score of %i", (given, percent, level) => {
    expect(scoreProcess(checks(...given))).toMatchObject({ percent, level });
  });
});

describe("summarizeProcess", () => {
  const good = checks("met", "met", "met", "not_applicable", "met");
  const poor = checks("not_met", "not_met", "met", "not_applicable", "not_met");
  const single = checks("not_applicable", "not_applicable", "not_applicable", "not_applicable", "not_met");

  it("adds up the reviews that have a score", () => {
    expect(summarizeProcess([good, good, poor, single])).toEqual({
      scored: 3,
      score: { met: 9, assessed: 12, percent: 75, level: "medium" },
      checks: [
        { check: "budget", met: 2, assessed: 3 }, { check: "risk", met: 2, assessed: 3 }, { check: "thesis", met: 3, assessed: 3 },
        { check: "pause", met: 0, assessed: 0 }, { check: "triggers", met: 2, assessed: 3 },
      ],
    });
  });

  it("waits for enough of them", () => {
    expect(summarizeProcess([good, good, single])).toMatchObject({ scored: 2, score: null });
    expect(summarizeProcess([])).toMatchObject({ scored: 0, score: null });
  });
});

describe("what became of a trade", () => {
  const price = (date: string, unitPrice: bigint): PricePoint => ({ date, unitPrice });
  const context = { benchmark: [price("2026-01-02", 1000n), price("2026-06-30", 1100n), price("2027-01-04", 1200n)], horizonMonths: 0 };
  const bought = price("2026-01-02", 200n);

  it("compares the last price with what was paid, over the same time as the benchmark", () => {
    const prices = [price("2026-01-02", 210n), price("2026-06-30", 150n), price("2026-07-01", 999n)];
    const outcome = measurePurchase({ ...context, bought, prices, through: "2026-06-30" });
    expect(outcome).toMatchObject({ from: "2026-01-02", to: "2026-06-30", returnPercent: -25, isShortPeriod: true });
    expect(outcome?.benchmarkPercent).toBeCloseTo(10);
    expect(measurePurchase({ ...context, benchmark: [], bought, prices, through: "2026-06-30" })).toMatchObject({ benchmarkPercent: null });
  });

  it("has no outcome before there is a later price", () => {
    expect(measurePurchase({ ...context, bought, prices: [price("2026-01-02", 210n)], through: "2026-06-30" })).toBeNull();
    expect(measurePurchase({ ...context, bought, prices: [], through: "2026-06-30" })).toBeNull();
    expect(measurePurchase({ ...context, bought: price("2026-01-02", 0n), prices: [price("2026-01-05", 210n)], through: "2026-06-30" })).toBeNull();
  });

  it("needs a year, or as long as the instrument is meant for", () => {
    const isShort = (to: string, horizonMonths: number | null) => measurePurchase({ ...context, horizonMonths, bought, prices: [price(to, 210n)], through: to })?.isShortPeriod;
    expect([isShort("2027-01-01", 0), isShort("2027-01-02", 0), isShort("2027-01-02", null)]).toEqual([true, false, false]);
    expect([isShort("2030-12-31", 60), isShort("2031-01-02", 60)]).toEqual([true, false]);
  });

  it("compares what a sale brought in with what the units had cost", () => {
    const sold = { ...context, heldSince: "2026-01-02", soldOn: "2026-06-30", costMinor: 1000n };
    expect(measureSale({ ...sold, netProceedsMinor: 900n })).toMatchObject({ from: "2026-01-02", to: "2026-06-30", returnPercent: expect.closeTo(-10), benchmarkPercent: expect.closeTo(10), isShortPeriod: true });
    expect(measureSale({ ...sold, costMinor: 0n, netProceedsMinor: 900n })).toBeNull();
  });
});

describe("docs/reviews.md", () => {
  const document = readFileSync(new URL("../../../../docs/reviews.md", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const rules = REVIEW_RULES;

  it("explains every check", () => {
    expect([...document.matchAll(/^\| `(\w+)` \|/gm)].map(([, check]) => check)).toEqual(PROCESS_CHECKS);
  });

  it.each([
    `paling banyak ${100 + rules.budgetTolerancePercent}% budgetmu`,
    `paling lambat ${rules.reasonWithinDays} hari setelah transaksi`,
    `dalam ${rules.reasonWithinDays} hari sebelum atau sesudah`,
    `\`high\` mulai ${rules.highPercent}%, \`medium\` mulai ${rules.mediumPercent}%`,
    `paling sedikit ${rules.minimumAssessed} pemeriksaan`,
    `di bawah ${rules.minimumMonths} bulan`,
    `dalam ${rules.summaryDays} hari terakhir`,
    `setelah ${rules.minimumReviews} tinjauan punya nilai`,
  ])("says %j", (sentence) => {
    expect(document).toContain(sentence);
  });
});
