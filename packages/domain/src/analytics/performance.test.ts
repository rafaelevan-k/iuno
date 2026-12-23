import { describe, expect, it } from "vitest";

import { assumeMissingDeposits, calculatePortfolioPerformance, MINIMUM_VOLATILITY_RETURNS, type PerformanceDay } from "./index.js";

const DAY_MS = 86_400_000;
const dateAfter = (start: string, days: number) => new Date(Date.parse(start) + days * DAY_MS).toISOString().slice(0, 10);
const day = (date: string, value: number, { deposits = 0, withdrawals = 0 } = {}): PerformanceDay =>
  ({ date, valueMinor: BigInt(value), depositsMinor: BigInt(deposits), withdrawalsMinor: BigInt(withdrawals) });
/** 3 August 2026 is a Monday. */
const MONDAY = "2026-08-03";
const opening = (value: number, date = MONDAY) => ({ date, valueMinor: BigInt(value) });

describe("calculatePortfolioPerformance", () => {
  it("does not read a large deposit as a gain", () => {
    // 100 grows by 10%, then ten times as much comes in and everything grows by 1%.
    const result = calculatePortfolioPerformance(opening(100_000), [
      day("2026-08-04", 110_000),
      day("2026-08-05", 1_122_110, { deposits: 1_001_000 }),
    ]);
    // 1.1 × 1122110 / 1111000 = 1.1 × 1.01
    expect(result.totalReturn).toBeCloseTo(0.111, 12);
    expect(result.maxDrawdown).toMatchObject({ ratio: 0 });
    expect(calculatePortfolioPerformance(opening(100_000), [day("2026-08-04", 10_100_000, { deposits: 10_000_000 })]).totalReturn).toBe(0);
  });

  it("counts what selling everything earned on its last day", () => {
    const result = calculatePortfolioPerformance(opening(100_000), [day("2026-08-04", 0, { withdrawals: 102_000 })]);
    expect(result.totalReturn).toBeCloseTo(0.02, 12);
    expect(calculatePortfolioPerformance(opening(100_000), [day("2026-08-04", 60_000, { withdrawals: 40_000 })]).totalReturn).toBe(0);
  });

  it("waits while the portfolio is empty and goes on with new money", () => {
    const result = calculatePortfolioPerformance(opening(0), [
      day("2026-08-03", 99_000, { deposits: 100_000 }),
      day("2026-08-04", 0, { withdrawals: 99_000 }),
      day("2026-08-05", 0),
      day("2026-08-06", 0),
      day("2026-08-07", 210_000, { deposits: 200_000 }),
    ]);
    // The costs of the first purchase count: 0.99 × 1 × 1.05
    expect(result.totalReturn).toBeCloseTo(0.0395, 12);
    expect(result.investedDays).toBe(3);
    expect(result.maxDrawdown?.ratio).toBeCloseTo(-0.01, 12);
    expect(result.maxDrawdown).toMatchObject({ peakDate: "2026-08-03", troughDate: "2026-08-03" });
  });

  it("says nothing about a portfolio that never had money", () => {
    const nothing = { investedDays: 0, totalReturn: null, annualizedReturn: null, dailyVolatility: null, annualizedVolatility: null, maxDrawdown: null };
    expect(calculatePortfolioPerformance(opening(0), [])).toEqual(nothing);
    // Income without money behind it has no return that could be expressed in percent.
    expect(calculatePortfolioPerformance(opening(0), [day("2026-08-04", 5_000)])).toEqual(nothing);
  });

  it("stays at a complete loss", () => {
    const result = calculatePortfolioPerformance(opening(100), [day("2026-08-04", 0), day("2026-08-05", 50, { deposits: 50 })]);
    expect(result.totalReturn).toBe(-1);
    expect(result.maxDrawdown).toEqual({ ratio: -1, peakDate: MONDAY, troughDate: "2026-08-04" });
  });

  it("finds the largest fall, not the last one", () => {
    const values = [120, 90, 130, 117, 140];
    const result = calculatePortfolioPerformance(opening(100), values.map((value, index) => day(dateAfter(MONDAY, index + 1), value)));
    expect(result.maxDrawdown).toEqual({ ratio: -0.25, peakDate: "2026-08-04", troughDate: "2026-08-05" });
  });

  it("annualizes from a full year on", () => {
    const growing = (days: number) => Array.from({ length: days }, (_, index) => day(dateAfter("2024-01-01", index + 1), index === days - 1 ? 121 : 100));
    const short = calculatePortfolioPerformance(opening(100, "2024-01-01"), growing(364));
    expect(short.totalReturn).toBeCloseTo(0.21, 12);
    expect(short).toMatchObject({ annualizedReturn: null, annualizedVolatility: null });
    expect(short.dailyVolatility).not.toBeNull();
    // Two years: the square root of 1.21.
    const long = calculatePortfolioPerformance(opening(100, "2024-01-01"), growing(731));
    expect(long.annualizedReturn).toBeCloseTo(0.1, 3);
    expect(long.annualizedVolatility).toBeCloseTo((long.dailyVolatility ?? 0) * Math.sqrt(261), 12);
  });

  it("measures the spread of weekdays and gives the weekend to Monday", () => {
    // Up 1% and down 1% in turns on weekdays; half of Monday's change already happens on Saturday.
    let value = 1e15;
    let weekday = 0;
    const days: PerformanceDay[] = [];
    for (let index = 1; weekday < 40; index += 1) {
      const date = dateAfter("2026-08-02", index);
      const weekdayNumber = new Date(date).getUTCDay();
      if (weekdayNumber === 6) value *= 1.005;
      else if (weekdayNumber !== 0) {
        const change = weekday % 2 === 0 ? 1.01 : 0.99;
        value *= weekdayNumber === 1 && weekday > 0 ? change / 1.005 : change;
        weekday += 1;
      }
      days.push(day(date, Math.round(value)));
    }
    const result = calculatePortfolioPerformance({ date: "2026-08-02", valueMinor: 10n ** 15n }, days);
    // Sample deviation of 20 × 0.01 and 20 × −0.01: 0.01 × √(40/39)
    expect(result.dailyVolatility).toBeCloseTo(0.01 * Math.sqrt(40 / 39), 9);
  });

  it("needs enough returns before it speaks of a spread", () => {
    const weekdays = Array.from({ length: 60 }, (_, index) => dateAfter(MONDAY, index + 1)).filter((date) => ![0, 6].includes(new Date(date).getUTCDay()));
    const flat = (count: number) => calculatePortfolioPerformance(opening(100), weekdays.slice(0, count).map((date) => day(date, 100)));
    expect(flat(MINIMUM_VOLATILITY_RETURNS - 1).dailyVolatility).toBeNull();
    expect(flat(MINIMUM_VOLATILITY_RETURNS).dailyVolatility).toBe(0);
  });

  it("refuses days that are out of order, and negative amounts", () => {
    expect(() => calculatePortfolioPerformance(opening(1), [day("2026-08-05", 1), day("2026-08-04", 1)])).toThrow(/in order/u);
    expect(() => calculatePortfolioPerformance(opening(1), [day("2026-08-04", 1), day("2026-08-04", 1)])).toThrow(/once/u);
    expect(() => calculatePortfolioPerformance(opening(1), [day("2026-08-02", 1)])).toThrow(/in order/u);
    expect(() => calculatePortfolioPerformance(opening(1), [day("2026-08-04", -1)])).toThrow(/non-negative/u);
  });
});

describe("assumeMissingDeposits", () => {
  const cash = (date: string, balance: bigint, depositsMinor = 0n, withdrawalsMinor = 0n) => ({ date, balanceMinor: balance, depositsMinor, withdrawalsMinor });
  const cover = (...days: ReturnType<typeof cash>[]) =>
    assumeMissingDeposits(days).map(({ balanceMinor, depositsMinor, assumedMinor }) => [balanceMinor, depositsMinor, assumedMinor]);

  it("leaves a complete ledger as it is", () => {
    expect(cover(cash("2026-08-03", 100n, 100n), cash("2026-08-04", 0n), cash("2026-08-05", 30n, 50n, 20n)))
      .toEqual([[100n, 100n, 0n], [0n, 0n, 0n], [30n, 50n, 0n]]);
  });

  it("adds what is missing on the day it was needed", () => {
    expect(cover(cash("2026-08-03", -100n), cash("2026-08-04", -100n), cash("2026-08-05", -150n), cash("2026-08-06", 20n)))
      .toEqual([[0n, 100n, 100n], [0n, 0n, 100n], [0n, 50n, 150n], [170n, 0n, 150n]]);
  });

  it("does not count money twice when its deposit was recorded later", () => {
    expect(cover(cash("2026-08-03", -100n), cash("2026-08-04", -40n, 60n), cash("2026-08-05", 10n, 50n)))
      .toEqual([[0n, 100n, 100n], [0n, 0n, 40n], [10n, 10n, 0n]]);
  });

  it("covers a new gap on the day that an old one is paid back", () => {
    // 60 comes in and pays back, but 80 is spent.
    expect(cover(cash("2026-08-03", -100n), cash("2026-08-04", -120n, 60n))).toEqual([[0n, 100n, 100n], [0n, 80n, 120n]]);
  });
});
