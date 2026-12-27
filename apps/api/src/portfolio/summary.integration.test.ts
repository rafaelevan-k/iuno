import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { PortfolioSummarySchema, PROBLEM_CODES } from "@iuno/contracts";
import { goals } from "@iuno/db/schema";
import { createTestDatabase, seedInstrument, seedMarketSnapshot, seedUser, type TestDatabase } from "@iuno/db/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { browser, signedInAs } from "../testing/browser.js";

const LEDGER = "/v1/portfolio/transactions";

describe("portfolio summary on PostgreSQL", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let ownerUserId: string;
  let fundId: string;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    ownerUserId = (await seedUser(database.db)).id;
    app = createApp({
      config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
      authenticate: signedInAs(ownerUserId),
      createUserServices: createUserServices(database.forUser),
    });
    fundId = (await seedInstrument(database.db, { name: "Dana Pasar Uang" })).id;
  });
  afterAll(async () => {
    await database?.close();
  });

  const record = async (type: string, occurredAt: string, grossAmount: string, fields: Record<string, unknown> = {}) => {
    const { body } = await browser(app).post(LEDGER).set("Idempotency-Key", randomUUID())
      .send({ type, grossAmount, occurredAt, ...fields }).expect(201);
    return body as { id: string };
  };
  const units = (quantity: string, unitPrice: string, instrumentId = fundId) => ({ instrumentId, quantity, unitPrice });
  const summary = async (asOf?: string) => {
    const query = asOf === undefined ? "" : `?${new URLSearchParams({ asOf })}`;
    return PortfolioSummarySchema.parse((await browser(app).get(`/v1/portfolio/summary${query}`).expect(200)).body);
  };
  const seedGoal = (targetAmount: string, targetAllocation: Record<string, string>, status = "active", userId = ownerUserId) =>
    database.db.insert(goals).values({
      userId, name: "Tujuan", targetAmount, targetDate: "2030-01-01", priority: 1, liquidityNeed: "0", targetAllocation, status,
      ...(status === "archived" ? { archivedAt: new Date() } : {}),
    });

  it("separates income, fees, and taxes, per instrument and in total", async () => {
    const stockId = (await seedInstrument(database.db, { assetClass: "equity", symbol: "ABCD", name: "Saham ABCD" })).id;
    await record("cash_deposit", "2026-08-01T01:00:00.000Z", "1000000", { feeAmount: "2500" });
    await record("subscription", "2026-08-01T03:00:00.000Z", "100000", { ...units("100", "1000"), feeAmount: "100" });
    await record("buy", "2026-08-01T03:00:00.000Z", "200000", { ...units("100", "2000", stockId), feeAmount: "300" });
    await record("dividend", "2026-08-05T03:00:00.000Z", "5000", { instrumentId: stockId, taxAmount: "500" });
    await record("sell", "2026-08-06T03:00:00.000Z", "220000", { ...units("100", "2200", stockId), feeAmount: "440", taxAmount: "220" });
    await record("fee", "2026-08-07T03:00:00.000Z", "10000");
    const voided = await record("coupon", "2026-08-08T03:00:00.000Z", "7000", { instrumentId: fundId });
    await browser(app).delete(`${LEDGER}/${voided.id}`).set("Idempotency-Key", randomUUID()).expect(204);

    const { incomeAndCosts, cashBalance, holdings } = await summary();
    // The stock was sold completely, but what it paid and cost still counts.
    expect(holdings.map(({ instrument }) => instrument.name)).toEqual(["Dana Pasar Uang"]);
    expect(incomeAndCosts).toMatchObject({ dividends: "5000", coupons: "0", fees: "10840", taxes: "720" });
    expect(incomeAndCosts.byInstrument).toMatchObject([
      { instrument: { id: fundId }, dividends: "0", coupons: "0", fees: "100", taxes: "0" },
      { instrument: { id: stockId }, dividends: "5000", coupons: "0", fees: "740", taxes: "720" },
    ]);
    // Deposits − purchases + sales + income − costs.
    expect(Number(cashBalance)).toBe(1_000_000 - 300_000 + 220_000 + 5_000 - 10_840 - 720);
  });

  it("warns that a deposit is missing, also when a later sale hides it", async () => {
    await record("subscription", "2026-08-01T18:00:00.000Z", "100000", units("100", "1000"));
    expect(await summary()).toMatchObject({
      cashBalance: "-100000", totalValue: "0", cashIncomplete: { missingAmount: "100000", since: "2026-08-02" },
    });

    await record("redemption", "2026-08-10T03:00:00.000Z", "120000", units("100", "1200"));
    expect(await summary()).toMatchObject({
      cashBalance: "20000", totalValue: "20000", cashIncomplete: { missingAmount: "100000", since: "2026-08-02" },
    });

    // Later the same day in Jakarta is early enough.
    await record("cash_deposit", "2026-08-02T10:00:00.000Z", "100000");
    expect(await summary()).toMatchObject({ cashBalance: "120000", cashIncomplete: null });
  });

  it("ignores entries and prices after `asOf`", async () => {
    await record("cash_deposit", "2026-08-01T01:00:00.000Z", "500000");
    await record("subscription", "2026-08-02T03:00:00.000Z", "100000", units("100", "1000"));
    await seedMarketSnapshot(database.db, fundId, { asOf: new Date("2026-08-03T10:00:00.000Z"), unitPrice: "1100" });
    await record("subscription", "2026-08-04T03:00:00.000Z", "120000", units("100", "1200"));
    await record("dividend", "2026-08-04T03:00:00.000Z", "3000", { instrumentId: fundId });
    await seedMarketSnapshot(database.db, fundId, { asOf: new Date("2026-08-05T10:00:00.000Z"), unitPrice: "1300" });
    await seedGoal("1000000", { money_market_fund: "100" });

    expect(await summary("2026-07-31T00:00:00.000Z")).toMatchObject({
      asOf: "2026-07-31T00:00:00.000Z", transactionCount: 0, totalValue: "0", holdings: [], allocationDrift: null,
    });
    // Exactly at the purchase, before there was a market price.
    expect(await summary("2026-08-02T10:00:00+07:00")).toMatchObject({
      asOf: "2026-08-02T03:00:00.000Z", transactionCount: 2, cashBalance: "400000",
      holdings: [{ quantity: "100", latestUnitPrice: "1000", priceQuality: "unavailable" }],
    });
    expect(await summary("2026-08-04T02:59:59.999Z")).toMatchObject({
      transactionCount: 2, cashBalance: "400000", totalValue: "510000", incomeAndCosts: { dividends: "0" },
      holdings: [{ quantity: "100", latestUnitPrice: "1100", priceAsOf: "2026-08-03T10:00:00.000Z" }],
      allocationDrift: null,
    });
    expect(await summary()).toMatchObject({
      asOf: "2026-08-05T10:00:00.000Z", transactionCount: 4, cashBalance: "283000", totalValue: "543000",
      holdings: [{ quantity: "200", latestUnitPrice: "1300" }], allocationDrift: { goalCount: 1 },
    });
  });

  it("refuses a moment in the future or without an offset", async () => {
    for (const asOf of [new Date(Date.now() + 60_000).toISOString(), "2026-08-01T00:00:00", "2026-08-01", "kemarin"]) {
      const { body } = await browser(app).get(`/v1/portfolio/summary?${new URLSearchParams({ asOf })}`).expect(400);
      expect(body).toMatchObject({ code: PROBLEM_CODES.validationError, errors: [{ path: ["query", "asOf"] }] });
    }
  });

  it("compares the allocation with the active goals, weighed by their target", async () => {
    await record("cash_deposit", "2026-08-01T01:00:00.000Z", "1000000");
    await record("subscription", "2026-08-01T03:00:00.000Z", "800000", units("800", "1000"));
    expect((await summary()).allocationDrift).toBeNull();

    await seedGoal("30000000", { money_market_fund: "100" });
    await seedGoal("10000000", { equity_fund: "60", bond_fund: "40" });
    await seedGoal("90000000", { equity: "100" }, "paused");
    await seedGoal("90000000", { equity: "100" }, "archived");
    await seedGoal("90000000", { equity: "100" }, "active", (await seedUser(database.db)).id);

    expect((await summary()).allocationDrift).toEqual({
      goalCount: 2,
      maxDriftPercent: "20",
      limitPercent: "5",
      isOverLimit: true,
      items: [
        { assetClass: "cash", percent: "20", targetPercent: "0", driftPercent: "20", driftAmount: "200000" },
        { assetClass: "equity_fund", percent: "0", targetPercent: "15", driftPercent: "-15", driftAmount: "-150000" },
        { assetClass: "bond_fund", percent: "0", targetPercent: "10", driftPercent: "-10", driftAmount: "-100000" },
        { assetClass: "money_market_fund", percent: "80", targetPercent: "75", driftPercent: "5", driftAmount: "50000" },
      ],
    });
  });

  it("leaves a difference up to the limit alone", async () => {
    await record("cash_deposit", "2026-08-01T01:00:00.000Z", "1000000");
    await record("subscription", "2026-08-01T03:00:00.000Z", "950000", units("950", "1000"));
    await seedGoal("30000000", { money_market_fund: "100" });
    expect((await summary()).allocationDrift).toMatchObject({ maxDriftPercent: "5", isOverLimit: false });
    await record("cash_deposit", "2026-08-02T01:00:00.000Z", "1000");
    expect((await summary()).allocationDrift).toMatchObject({ maxDriftPercent: "5.09", isOverLimit: true });
  });

  it("does not count cash below zero as something that is held", async () => {
    await record("subscription", "2026-08-01T03:00:00.000Z", "800000", units("800", "1000"));
    await seedGoal("30000000", { money_market_fund: "100" });
    expect((await summary()).allocationDrift).toMatchObject({
      maxDriftPercent: "0", items: [{ assetClass: "money_market_fund", percent: "100", driftPercent: "0" }],
    });
  });

  it("can still be calculated after a purchase and its sale in the same minute", async () => {
    const at = "2026-08-01T03:00:00.000Z";
    await record("cash_deposit", at, "100000");
    const bought = await record("subscription", at, "100000", units("100", "1000"));
    await record("redemption", at, "110000", units("100", "1100"));
    expect(await summary()).toMatchObject({ realizedPnl: "10000", cashBalance: "110000", holdings: [], cashIncomplete: null });

    await browser(app).put(`${LEDGER}/${bought.id}`).set("Idempotency-Key", randomUUID())
      .send({ type: "subscription", grossAmount: "90000", occurredAt: at, ...units("100", "900") }).expect(200);
    expect((await summary()).realizedPnl).toBe("20000");
  });
});
