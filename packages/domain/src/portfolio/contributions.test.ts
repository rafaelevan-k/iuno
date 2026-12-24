import { describe, expect, it } from "vitest";

import { summarizeContributions } from "./index.js";

const on = (date: string, amountMinor = 100n) => ({ date, amountMinor });
const summarize = (deposits: { date: string; amountMinor: bigint }[], today = "2026-12-24", shownMonths = 3) => summarizeContributions({ deposits, today, shownMonths });

describe("summarizeContributions", () => {
  it("adds up each month and keeps the ones without a deposit", () => {
    expect(summarize([on("2026-12-24", 5n), on("2026-10-31", 2n), on("2026-12-01", 7n)]).months).toEqual([
      { month: "2026-10", depositsMinor: 2n },
      { month: "2026-11", depositsMinor: 0n },
      { month: "2026-12", depositsMinor: 12n },
    ]);
  });

  it("goes back over the turn of the year, also on the last day of a long month", () => {
    expect(summarize([], "2027-01-31").months.map(({ month }) => month)).toEqual(["2026-11", "2026-12", "2027-01"]);
    expect(summarize([], "2027-03-31").months.map(({ month }) => month)).toEqual(["2027-01", "2027-02", "2027-03"]);
  });

  it.each([
    ["none", [], 0],
    ["only this month", ["2026-12-01"], 1],
    ["this month and the two before", ["2026-12-01", "2026-11-30", "2026-10-01"], 3],
    ["not yet this month", ["2026-11-30", "2026-10-01"], 2],
    ["a month was missed", ["2026-12-01", "2026-10-01"], 1],
    ["the last month was missed", ["2026-10-01", "2026-09-01"], 0],
    ["twice in one month", ["2026-12-01", "2026-12-20", "2026-11-02"], 2],
    ["longer than what is shown", ["2026-12-01", "2026-11-01", "2026-10-01", "2026-09-01", "2026-08-01"], 5],
  ])("counts the months in a row: %s", (_name, dates, streak) => {
    expect(summarize(dates.map((date) => on(date))).streak).toBe(streak);
  });

  it("names the first month, also when it is too long ago to be shown", () => {
    expect(summarize([]).firstMonth).toBeNull();
    expect(summarize([on("2026-12-01"), on("2024-02-29")]).firstMonth).toBe("2024-02");
  });

  it("does not take a deposit of nothing for one", () => {
    expect(summarize([on("2026-12-01", 0n)])).toMatchObject({ firstMonth: null, streak: 0 });
    expect(() => summarize([on("2026-12-01", -1n)])).toThrow("amountMinor");
  });
});
