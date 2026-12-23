import { describe, expect, it } from "vitest";
import { timeTicks } from "./time-ticks";

const dates = (from: string, to: string) => {
  const { unit, ticks } = timeTicks(Date.parse(from), Date.parse(to));
  return [unit, ...ticks.map((time) => new Date(time).toISOString().slice(0, 10))];
};

describe("the dates under a chart", () => {
  it("are days that count back from the last one", () => {
    expect(dates("2026-12-20", "2026-12-22")).toEqual(["day", "2026-12-20", "2026-12-21", "2026-12-22"]);
    expect(dates("2026-11-23", "2026-12-23")).toEqual(["day", "2026-11-25", "2026-12-02", "2026-12-09", "2026-12-16", "2026-12-23"]);
    expect(dates("2026-12-20", "2026-12-20")).toEqual(["day", "2026-12-20"]);
  });

  it("are the first days of evenly spaced months once there are many", () => {
    expect(dates("2026-06-23", "2026-12-23")).toEqual(["month", "2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"]);
    expect(dates("2025-10-29", "2026-12-23")).toEqual(["month", "2025-11-01", "2026-01-01", "2026-03-01", "2026-05-01", "2026-07-01", "2026-09-01", "2026-11-01"]);
  });

  it("stay few, however long it is", () => {
    for (let days = 1; days < 15_000; days += 37) {
      const { ticks } = timeTicks(Date.parse("2001-03-14"), Date.parse("2001-03-14") + days * 86_400_000);
      expect(ticks.length, `${days} days`).toBeGreaterThan(1);
      expect(ticks.length, `${days} days`).toBeLessThanOrEqual(8);
    }
  });
});
