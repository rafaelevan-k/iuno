import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { PortfolioPerformanceSchema, PROBLEM_CODES, type PerformancePeriod } from "@iuno/contracts";
import { PortfolioRepository, PriceRepository } from "@iuno/db";
import { holdingSnapshotPositions, holdingSnapshots } from "@iuno/db/schema";
import { createTestDatabase, seedInstrument, seedMarketSnapshot, seedUser, type TestDatabase } from "@iuno/db/testing";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { browser, signedInAs } from "../testing/browser.js";
import { closeOf, datesBetween } from "./daily-values.js";
import { PerformanceService } from "./performance.js";
import { PortfolioService } from "./service.js";
import { recordDailyValues } from "./snapshots.js";

const LEDGER = "/v1/portfolio/transactions";
const at = (date: string, hour = 10) => `${date}T${String(hour).padStart(2, "0")}:00:00+07:00`;
/** The evening of that date in Jakarta. */
const evening = (date: string) => new Date(at(date, 21));

describe("daily values and performance on PostgreSQL", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let userId: string;
  let shareId: string;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    app = createApp({
      config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
      authenticate: signedInAs(userId),
      createUserServices: createUserServices(database.forUser),
    });
    shareId = (await seedInstrument(database.db, { assetClass: "equity", symbol: "ABCD", name: "Saham ABCD" })).id;
  });
  afterAll(async () => {
    await database?.close();
  });

  const mutation = (request: ReturnType<ReturnType<typeof browser>["post"]>) => request.set("Idempotency-Key", randomUUID());
  const record = async (type: string, occurredAt: string, grossAmount: string, fields: Record<string, unknown> = {}) =>
    (await mutation(browser(app).post(LEDGER)).send({ type, grossAmount, occurredAt, ...fields }).expect(201)).body as { id: string };
  const shares = (quantity: string, unitPrice: string, instrumentId = shareId) => ({ instrumentId, quantity, unitPrice });
  const seedPrice = (date: string, unitPrice: string, instrumentId = shareId) =>
    seedMarketSnapshot(database.db, instrumentId, { asOf: new Date(at(date, 0)), receivedAt: new Date(), unitPrice });
  const seedPrices = async (from: string, unitPrices: readonly string[]) => {
    const dates = datesBetween(from, new Date(Date.parse(from) + (unitPrices.length - 1) * 86_400_000).toISOString().slice(0, 10));
    for (const [index, date] of dates.entries()) await seedPrice(date, unitPrices[index] ?? "");
  };
  const ledger = () => new PortfolioRepository(database.db, userId);
  const performance = async (now: Date, period: PerformancePeriod = "all") =>
    PortfolioPerformanceSchema.parse(await new PerformanceService(ledger(), new PriceRepository(database.db, userId), undefined, () => now).getPerformance({ period }));
  const recordValues = (now: Date) => recordDailyValues(database.worker, userId, { traceId: "test", now });
  const stored = async () => (await database.db.select().from(holdingSnapshots).orderBy(asc(holdingSnapshots.asOf), asc(holdingSnapshots.version)))
    .map((row) => ({ ...row, date: jakartaDateOf(row.asOf) }));
  const positionsOf = (snapshotId: string) => database.db.select().from(holdingSnapshotPositions).where(eq(holdingSnapshotPositions.holdingSnapshotId, snapshotId));

  describe("performance", () => {
    it("does not show a large deposit as a gain", async () => {
      await record("cash_deposit", at("2026-08-03"), "100000");
      await record("buy", at("2026-08-03"), "100000", shares("100", "1000"));
      await seedPrices("2026-08-03", ["1000", "1100", "1100", "1100"]);
      await record("cash_deposit", at("2026-08-05"), "10000000");

      const result = await performance(evening("2026-08-06"));
      expect(result).toMatchObject({
        from: "2026-08-03", to: "2026-08-06", interval: "day",
        openingValue: "0", closingValue: "10110000", netDeposits: "10100000", gain: "10000",
        returnPercent: "10", annualizedReturnPercent: null, dailyVolatilityPercent: null, annualizedVolatilityPercent: null,
        maxDrawdown: { percent: "0" }, assumedDeposits: "0",
        priceCoverage: { status: "complete", completeDays: 4, totalDays: 4, incomplete: [] },
      });
      expect(result.points.map(({ date, value, netDeposits }) => [date, value, netDeposits])).toEqual([
        ["2026-08-03", "100000", "100000"],
        ["2026-08-04", "110000", "100000"],
        ["2026-08-05", "10110000", "10100000"],
        ["2026-08-06", "10110000", "10100000"],
      ]);
    });

    it("compares a period with the end of the day it starts on", async () => {
      await record("cash_deposit", at("2026-06-01"), "1000000");
      await record("buy", at("2026-06-01"), "1000000", shares("1000", "1000"));
      await seedPrice("2026-06-01", "1000");
      await seedPrice("2026-07-15", "1500");
      await seedPrice("2026-08-14", "1200");
      await seedPrice("2026-08-15", "1800");

      expect(await performance(evening("2026-08-15"), "1m")).toMatchObject({
        from: "2026-07-15", openingValue: "1500000", closingValue: "1800000", netDeposits: "0", gain: "300000", returnPercent: "20",
        maxDrawdown: { percent: "-20", peakDate: "2026-07-15", troughDate: "2026-08-14" },
      });
      // The deposit was before the period, but the chart still compares with all of them.
      expect((await performance(evening("2026-08-15"), "1m")).points[0]).toMatchObject({ date: "2026-07-15", netDeposits: "1000000" });
      // Longer than the portfolio exists: then it starts with the first day, costs included.
      expect(await performance(evening("2026-08-15"), "6m")).toMatchObject({ from: "2026-06-01", openingValue: "0", gain: "800000", returnPercent: "80" });
    });

    it("leaves out a deposit on the day that a period is compared with", async () => {
      await record("cash_deposit", at("2026-07-15"), "100000");
      await record("cash_deposit", at("2026-06-01"), "100000");
      await record("buy", at("2026-06-01"), "100000", shares("100", "1000"));
      await seedPrice("2026-06-01", "1000");
      await seedPrice("2026-08-15", "1500");
      expect(await performance(evening("2026-08-15"), "1m")).toMatchObject({ openingValue: "200000", closingValue: "250000", netDeposits: "0", gain: "50000", returnPercent: "25" });
    });

    it("marks days on which the value is an estimate", async () => {
      await record("cash_deposit", at("2026-08-03"), "300000");
      await record("buy", at("2026-08-03"), "100000", shares("100", "1000"));
      const fundId = (await seedInstrument(database.db, { name: "Dana Pasar Uang" })).id;
      await record("subscription", at("2026-08-05"), "100000", shares("100", "1000", fundId));
      await seedPrice("2026-08-04", "1000");

      // A price is good for five days after its own: until 9 August.
      const result = await performance(evening("2026-08-11"));
      expect(result.points.map(({ priceCoverage }) => priceCoverage)).toEqual([
        "none", "complete", "partial", "partial", "partial", "partial", "partial", "none", "none",
      ]);
      expect(result.priceCoverage).toEqual({
        status: "partial", completeDays: 1, totalDays: 9,
        incomplete: [{ instrumentId: fundId, name: "Dana Pasar Uang", days: 7 }, { instrumentId: shareId, name: "Saham ABCD", days: 3 }],
      });
    });

    it("counts money that was spent without a deposit as deposited then", async () => {
      await record("buy", at("2026-08-03"), "100000", shares("100", "1000"));
      await seedPrices("2026-08-03", ["1000", "1100", "1100"]);
      expect(await performance(evening("2026-08-04"))).toMatchObject({
        closingValue: "110000", netDeposits: "100000", gain: "10000", returnPercent: "10", assumedDeposits: "100000",
      });
      // The same money, recorded two days late, is not extra.
      await record("cash_deposit", at("2026-08-05"), "100000");
      expect(await performance(evening("2026-08-05"))).toMatchObject({
        closingValue: "110000", netDeposits: "100000", gain: "10000", returnPercent: "10", assumedDeposits: "0",
      });
    });

    it("bridges the time in which the portfolio was empty", async () => {
      await record("cash_deposit", at("2026-08-03"), "100000");
      await record("buy", at("2026-08-03"), "100000", shares("100", "1000"));
      await seedPrices("2026-08-03", ["1000", "1100"]);
      await record("sell", at("2026-08-04"), "110000", shares("100", "1100"));
      await record("cash_withdrawal", at("2026-08-04"), "110000");
      await record("cash_deposit", at("2026-08-10"), "200000");

      const result = await performance(evening("2026-08-11"));
      expect(result).toMatchObject({ closingValue: "200000", netDeposits: "190000", gain: "10000", returnPercent: "10" });
      expect(result.points.slice(1, 8).map(({ value }) => value)).toEqual(["0", "0", "0", "0", "0", "0", "200000"]);
    });

    it("shows long histories by the week and annualizes them", async () => {
      await record("cash_deposit", at("2024-08-05"), "100000");
      await record("buy", at("2024-08-05"), "100000", shares("100", "1000"));
      await seedPrice("2024-08-05", "1000");
      await seedPrice("2026-08-05", "1210");

      const result = await performance(evening("2026-08-05"));
      expect(result).toMatchObject({ interval: "week", returnPercent: "21", priceCoverage: { status: "partial", totalDays: 731 } });
      // The square root of 1.21, over 731 days.
      expect(Number(result.annualizedReturnPercent)).toBeCloseTo(10, 1);
      expect(result.annualizedVolatilityPercent).not.toBeNull();
      expect(result.points).toHaveLength(106);
      expect(result.points.at(0)?.date).toBe("2024-08-05");
      expect(result.points.slice(-2)).toMatchObject([{ date: "2026-07-29", priceCoverage: "none" }, { date: "2026-08-05", value: "121000", priceCoverage: "partial" }]);
      expect(await performance(evening("2026-08-05"), "1y")).toMatchObject({ interval: "day", from: "2025-08-05", returnPercent: "21" });
    });

    it("has nothing to say about an empty ledger", async () => {
      const { body } = await browser(app).get("/v1/portfolio/performance").expect(200);
      expect(PortfolioPerformanceSchema.parse(body)).toMatchObject({
        period: "all", from: null, points: [], closingValue: "0", returnPercent: null, maxDrawdown: null, priceCoverage: { status: "complete", totalDays: 0 },
      });
    });

    it("answers for today and refuses an unknown period", async () => {
      await record("cash_deposit", new Date(Date.now() - 1_000).toISOString(), "100000");
      const { body, headers } = await browser(app).get("/v1/portfolio/performance?period=1m").expect(200);
      expect(headers["cache-control"]).toBe("no-store");
      expect(PortfolioPerformanceSchema.parse(body)).toMatchObject({ period: "1m", closingValue: "100000", returnPercent: "0" });
      const refused = await browser(app).get("/v1/portfolio/performance?period=2w").expect(400);
      expect(refused.body).toMatchObject({ code: PROBLEM_CODES.validationError, errors: [{ path: ["query", "period"] }] });
    });

    it("does not show what somebody else has", async () => {
      await record("cash_deposit", at("2026-08-03"), "100000");
      userId = (await seedUser(database.db)).id;
      expect((await performance(evening("2026-08-04"))).points).toEqual([]);
    });
  });

  describe("stored values", () => {
    it("fills in every day since the first transaction, once", async () => {
      await record("cash_deposit", at("2026-08-03"), "150000");
      await record("buy", at("2026-08-03"), "100000", { ...shares("100", "1000"), feeAmount: "150" });
      const { id: priceId } = await seedPrice("2026-08-04", "1100");
      await record("dividend", at("2026-08-05"), "5000", { instrumentId: shareId, taxAmount: "500" });

      expect(await recordValues(evening("2026-08-06"))).toEqual({ added: 3 });
      expect(await recordValues(evening("2026-08-06"))).toEqual({ added: 0 });
      const days = await stored();
      expect(days.map(({ date, version, totalValue, cashBalance, deposits, priceCoverage }) => [date, version, totalValue, cashBalance, deposits, priceCoverage])).toEqual([
        ["2026-08-03", 1, "149850.00", "49850.00", "150000.00", "none"],
        ["2026-08-04", 1, "159850.00", "49850.00", "0.00", "complete"],
        ["2026-08-05", 1, "164350.00", "54350.00", "0.00", "complete"],
      ]);
      expect(await positionsOf(days[2]?.id ?? "")).toMatchObject([{
        instrumentId: shareId, marketSnapshotId: priceId, quantity: "100.00000000", unitPrice: "1100.00000000", priceQuality: "valid",
        costBasis: "100150.00", marketValue: "110000.00", unrealizedPnl: "9850.00", incomeAmount: "5000.00", feeAmount: "150.00", taxAmount: "500.00",
        allocation: "0.6693033161",
      }]);
      // The next day only adds itself.
      expect(await recordValues(evening("2026-08-07"))).toEqual({ added: 1 });
    });

    it("gives the days after a corrected transaction a new version and keeps the old one", async () => {
      await record("cash_deposit", at("2026-08-03"), "500000");
      const bought = await record("buy", at("2026-08-05"), "100000", shares("100", "1000"));
      await recordValues(evening("2026-08-08"));
      const { headers } = await browser(app).get(`${LEDGER}/${bought.id}`).expect(200);
      await browser(app).put(`${LEDGER}/${bought.id}`).set("Idempotency-Key", randomUUID()).set("If-Match", String(headers.etag))
        .send({ type: "buy", grossAmount: "200000", occurredAt: at("2026-08-05"), ...shares("200", "1000") }).expect(200);

      expect(await recordValues(evening("2026-08-08"))).toEqual({ added: 3 });
      const days = await stored();
      expect(days.map(({ date, version, cashBalance }) => [date, version, cashBalance])).toEqual([
        ["2026-08-03", 1, "500000.00"], ["2026-08-04", 1, "500000.00"],
        ["2026-08-05", 1, "400000.00"], ["2026-08-05", 2, "300000.00"],
        ["2026-08-06", 1, "400000.00"], ["2026-08-06", 2, "300000.00"],
        ["2026-08-07", 1, "400000.00"], ["2026-08-07", 2, "300000.00"],
      ]);
      await expect(database.db.update(holdingSnapshots).set({ totalValue: "1" })).rejects.toMatchObject({ cause: { message: expect.stringContaining("immutable") } });
    });

    it("follows splits that are added and cancelled later", async () => {
      await record("cash_deposit", at("2026-08-03"), "100000");
      await record("buy", at("2026-08-03"), "100000", shares("100", "1000"));
      await seedPrices("2026-08-03", ["1000", "1000", "200", "200"]);
      await recordValues(evening("2026-08-07"));
      const { body } = await mutation(browser(app).post(`/v1/instruments/${shareId}/corporate-actions`))
        .send({ type: "stock_split", effectiveDate: "2026-08-05", unitsBefore: "1", unitsAfter: "5", source: "KSEI" }).expect(201);

      expect(await recordValues(evening("2026-08-07"))).toEqual({ added: 2 });
      expect((await stored()).filter(({ version }) => version === 2).map(({ date, totalValue }) => [date, totalValue]))
        .toEqual([["2026-08-05", "100000.00"], ["2026-08-06", "100000.00"]]);
      expect(await performance(evening("2026-08-06"))).toMatchObject({ returnPercent: "0", maxDrawdown: { percent: "0" } });

      await mutation(browser(app).delete(`/v1/instruments/${shareId}/corporate-actions/${body.id}`)).expect(204);
      expect(await recordValues(evening("2026-08-07"))).toEqual({ added: 2 });
      expect((await stored()).at(-1)).toMatchObject({ version: 3, totalValue: "20000.00" });
    });

    it("stores cash below zero while a deposit is missing", async () => {
      await record("buy", at("2026-08-03"), "100000", shares("100", "1000"));
      expect(await recordValues(evening("2026-08-04"))).toEqual({ added: 1 });
      expect(await stored()).toMatchObject([{ cashBalance: "-100000.00", totalValue: "0.00", totalCost: "100000.00" }]);
      expect(await positionsOf((await stored())[0]?.id ?? "")).toMatchObject([{ allocation: "1.0000000000", priceQuality: "unavailable", marketSnapshotId: null }]);
    });

    it("empties the days of a transaction that was voided", async () => {
      const { id } = await record("cash_deposit", at("2026-08-03"), "100000");
      await recordValues(evening("2026-08-05"));
      await mutation(browser(app).delete(`${LEDGER}/${id}`)).expect(204);
      expect(await recordValues(evening("2026-08-05"))).toEqual({ added: 2 });
      expect((await stored()).filter(({ version }) => version === 2)).toMatchObject([{ totalValue: "0.00", deposits: "0.00" }, { totalValue: "0.00" }]);
      expect(await recordValues(evening("2026-08-05"))).toEqual({ added: 0 });
    });

    it("gives every day the value that the summary of that moment has", async () => {
      let state = 7;
      const random = (maximum: number) => { state = (state * 16_807) % 2_147_483_647; return state % maximum; };
      const bondId = (await seedInstrument(database.db, { assetClass: "government_bond", symbol: "ORI", name: "Obligasi" })).id;
      const dates = datesBetween("2026-08-01", "2026-08-31");
      await record("cash_deposit", at("2026-08-01", 1), "2000000");
      for (const date of dates) {
        const [instrumentId, quantity, unitPrice] = [[shareId, bondId][random(2)], 1 + random(90), 900 + random(300)];
        if (random(3) === 0) await record("buy", at(date, random(24)), String(quantity * unitPrice), { ...shares(String(quantity), String(unitPrice), instrumentId), feeAmount: String(random(900)) });
        if (random(6) === 0) await record("cash_deposit", at(date, random(24)), String(1 + random(100_000)));
        if (random(9) === 0) await record("dividend", at(date, random(24)), "4000", { instrumentId, taxAmount: "400" });
        if (random(2) === 0) await seedMarketSnapshot(database.db, instrumentId ?? "", { asOf: new Date(at(date, random(24))), receivedAt: new Date(), unitPrice: String(900 + random(300)), qualityStatus: ["valid", "warning", "stale", "invalid"][random(4)] ?? "valid" });
      }
      const action = (instrumentId: string, fields: Record<string, unknown>) =>
        mutation(browser(app).post(`/v1/instruments/${instrumentId}/corporate-actions`)).send({ source: "KSEI", ...fields }).expect(201);
      await action(shareId, { type: "stock_split", effectiveDate: "2026-08-12", unitsBefore: "1", unitsAfter: "2" });
      await action(bondId, { type: "bond_maturity", effectiveDate: "2026-08-25", principalPerUnit: "1000" });

      const now = evening("2026-08-31");
      await recordValues(now);
      const days = await stored();
      expect(days).toHaveLength(30);
      const service = new PortfolioService(ledger());
      for (const day of days) {
        const summary = await service.getSummary({ asOf: closeOf(day.date).toISOString() });
        expect([day.totalValue, day.totalCost, day.cashBalance, day.realizedPnl, day.unrealizedPnl].map(Number), day.date)
          .toEqual([summary.totalValue, summary.investedAmount, summary.cashBalance, summary.realizedPnl, summary.unrealizedPnl].map(Number));
        const positions = await positionsOf(day.id);
        expect(new Map(positions.map((position) => [position.instrumentId, [Number(position.marketValue), position.priceQuality]])))
          .toEqual(new Map(summary.holdings.map((holding) => [holding.instrument.id, [Number(holding.currentValue), holding.priceQuality]])));
      }
      const { points, closingValue } = await performance(now);
      expect(points.slice(0, -1).map(({ value }) => Number(value))).toEqual(days.map(({ totalValue }) => Number(totalValue)));
      expect(closingValue).toBe((await service.getSummary({ asOf: now.toISOString() })).totalValue);
    });
  });
});
