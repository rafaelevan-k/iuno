import { describe, expect, it } from "vitest";
import type { Run, Step } from "./simulate.js";
import { rupiah } from "./testing/market.js";
import { chooseBest, conclude, listFolds, walkForward, type FoldResult, type Runs } from "./walk-forward.js";

const months = Array.from({ length: 24 }, (_, index) => `${2022 + Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, "0")}-03`);
/** Only what differs between the runs matters here: what the holdings cost, and what did not suit. */
const runsOf = (strategyId: string, costOn: (month: string) => number, violationsOn: (month: string) => Step["orders"][number]["violations"] = () => []): Runs => {
  const run: Run = {
    strategyId, investorId: "i", purchases: [], cancelled: 0,
    days: months.map((date) => ({ date, valueMinor: rupiah(1_000_000), depositsMinor: 0n, withdrawalsMinor: 0n })),
    steps: months.map((on) => ({ on, action: "CONSIDER_BUY", rankings: {}, orders: [{ instrumentId: "a", violations: violationsOn(on) }], targetGap: null, isOverLimit: false, annualCost: costOn(on) })),
  };
  return { strategyId, runs: [run] };
};
const whole = { from: "2022-01-01", to: "2023-12-31" };
const current = runsOf("now", () => 1.5);

describe("folds", () => {
  it("test on the months right after those that were chosen with", () => {
    expect(listFolds("2016-01-01", "2020-12-31", { trainMonths: 36, testMonths: 12 })).toEqual([
      { trainFrom: "2016-01-01", trainTo: "2018-12-31", testFrom: "2019-01-01", testTo: "2019-12-31" },
      { trainFrom: "2016-01-01", trainTo: "2019-12-31", testFrom: "2020-01-01", testTo: "2020-12-31" },
    ]);
  });

  it("leave out a period that is not complete", () => {
    expect(listFolds("2016-01-01", "2019-12-30", { trainMonths: 36, testMonths: 12 })).toEqual([]);
  });
});

describe("choosing weights", () => {
  it("keeps the current ones when nothing is better", () => {
    expect(chooseBest(current, [runsOf("same", () => 1.5), runsOf("dearer", () => 2)], whole).strategyId).toBe("now");
  });

  it("takes what is better, but never when more of its purchases do not suit", () => {
    const cheaper = runsOf("cheaper", () => 1);
    expect(chooseBest(current, [cheaper], whole).strategyId).toBe("cheaper");
    // Better for two investors, but the third was once sold something too risky.
    const reckless = runsOf("reckless", () => 0.5, (month) => month === "2022-05-03" ? ["risk"] : []);
    const three = (one: Runs, other = one) => ({ strategyId: one.strategyId, runs: [...other.runs, ...other.runs, ...one.runs] });
    expect(chooseBest(three(current), [three(cheaper)], whole).strategyId).toBe("cheaper");
    expect(chooseBest(three(current), [three(reckless, cheaper)], whole).strategyId).toBe("now");
  });

  it("does not know how the test went", () => {
    // The best of the first year is the worst of the second.
    const early = runsOf("early", (month) => month < "2023" ? 1 : 3);
    const late = runsOf("late", (month) => month < "2023" ? 2 : 0.5);
    const [result] = walkForward(current, [early, late], listFolds("2022-01-01", "2023-12-31", { trainMonths: 12, testMonths: 12 }));
    expect(result).toMatchObject({ chosen: "early", trained: { better: 1, worse: 0 }, tested: { better: 0, worse: 1 }, holds: false });
  });

  it("holds when the choice is still better afterwards", () => {
    const [result] = walkForward(current, [runsOf("cheaper", () => 1)], listFolds("2022-01-01", "2023-12-31", { trainMonths: 12, testMonths: 12 }));
    expect(result).toMatchObject({ chosen: "cheaper", holds: true });
  });
});

describe("the conclusion", () => {
  const verdict = { better: 1, worse: 0, isLessSuitable: false };
  const fold = (holds: boolean): FoldResult => ({ trainFrom: "", trainTo: "", testFrom: "", testTo: "", chosen: "other", trained: verdict, tested: verdict, holds });
  const final = { strategyId: "other", verdict };

  it("proposes weights that held in most tests on recorded prices", () => {
    expect(conclude("recorded", [fold(true), fold(true), fold(false)], final, "now")).toEqual({ proposed: "other" });
  });

  it("proposes nothing from made-up prices, however good it looks", () => {
    expect(conclude("synthetic", [fold(true), fold(true), fold(true)], final, "now")).toEqual({ proposed: null, because: ["synthetic_data"] });
  });

  it("proposes nothing after too few tests, or when it did not hold", () => {
    expect(conclude("recorded", [fold(true), fold(true)], final, "now")).toEqual({ proposed: null, because: ["too_few_tests"] });
    expect(conclude("recorded", [fold(true), fold(false), fold(false)], final, "now")).toEqual({ proposed: null, because: ["does_not_hold"] });
    expect(conclude("recorded", [], final, "now")).toEqual({ proposed: null, because: ["too_few_tests", "does_not_hold"] });
  });

  it("keeps the current weights when nothing is better", () => {
    expect(conclude("recorded", [fold(false), fold(false), fold(false)], { strategyId: "now", verdict }, "now")).toEqual({ proposed: null, because: ["nothing_better"] });
  });
});
