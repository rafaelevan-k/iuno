import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import {
  PortfolioSummarySchema,
  PortfolioTransactionSchema,
  PROBLEM_CODES,
} from "@iuno/contracts";
import { createPortfolioRepository } from "@iuno/db";
import {
  createTestDatabase,
  seedInstrument,
  seedMarketSnapshot,
  type TestDatabase,
} from "@iuno/db/testing";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { PortfolioService } from "./service.js";

const LEDGER = "/v1/portfolio/transactions";

describe("portfolio API on PostgreSQL", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let instrumentId: string;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    const repository = await createPortfolioRepository(database.db, {
      provider: "test",
      subject: "owner",
    });
    app = createApp({
      config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
      portfolioOperations: new PortfolioService(repository),
    });
    instrumentId = (await seedInstrument(database.db)).id;
  });
  afterAll(async () => {
    await database?.close();
  });

  const subscription = (quantity: string, grossAmount: string, overrides = {}) => ({
    type: "subscription",
    instrumentId,
    quantity,
    unitPrice: "1000",
    grossAmount,
    occurredAt: "2026-08-02T03:00:00.000Z",
    idempotencyKey: randomUUID(),
    ...overrides,
  });
  const create = (body: object) => request(app).post(LEDGER).send(body);
  const summary = async () =>
    PortfolioSummarySchema.parse(
      (await request(app).get("/v1/portfolio/summary").expect(200)).body,
    );

  it("starts with an empty, contract-valid summary", async () => {
    expect(await summary()).toMatchObject({ totalValue: "0", transactionCount: 0, holdings: [] });
  });

  it.each([
    ["1", "1000"],
    ["1.5", "1500"],
    ["0.000001", "0"],
  ])("creates and replays a subscription of %s units", async (quantity, gross) => {
    const body = subscription(quantity, gross);
    const created = await create(body).expect(201);
    const replayed = await create(body).expect(200);

    expect(PortfolioTransactionSchema.parse(created.body)).toMatchObject({ quantity, grossAmount: gross });
    expect(replayed.headers["idempotency-replayed"]).toBe("true");
    expect(replayed.body).toEqual(created.body);
    expect((await summary()).holdings[0]?.quantity).toBe(quantity);
  });

  it("rejects a reused key with a different payload without storing it", async () => {
    const body = subscription("1.5", "1500");
    await create(body).expect(201);
    const conflict = await create({ ...body, quantity: "2", grossAmount: "2000" }).expect(409);

    expect(conflict.body.code).toBe(PROBLEM_CODES.idempotencyConflict);
    expect((await summary()).transactionCount).toBe(1);
  });

  it("corrects a fractional entry with the values the API returned", async () => {
    const { body } = await create(subscription("1.5", "1500")).expect(201);
    const corrected = await request(app).put(`${LEDGER}/${body.id}`).send({
      type: body.type,
      instrumentId,
      quantity: body.quantity,
      unitPrice: "1200",
      grossAmount: "1800",
      feeAmount: body.feeAmount,
      taxAmount: body.taxAmount,
      occurredAt: body.occurredAt,
    }).expect(200);

    expect(corrected.body).toMatchObject({ id: body.id, quantity: "1.5", cashAmount: "-1800" });
    expect((await summary()).holdings[0]).toMatchObject({ quantity: "1.5", costBasis: "1800" });
  });

  it("rejects overselling and protects lots that later sales use", async () => {
    const bought = await create(subscription("1.5", "1500")).expect(201);
    const later = { type: "redemption", occurredAt: "2026-08-03T03:00:00.000Z" };

    const oversold = await create(subscription("1.6", "1600", later)).expect(409);
    expect(oversold.body.code).toBe(PROBLEM_CODES.portfolioConflict);

    const sold = await create(subscription("0.5", "500", later)).expect(201);
    await request(app).delete(`${LEDGER}/${bought.body.id}`).expect(409);

    await request(app).delete(`${LEDGER}/${sold.body.id}`).expect(204);
    await request(app).delete(`${LEDGER}/${bought.body.id}`).expect(204);
    expect(await summary()).toMatchObject({ transactionCount: 0, holdings: [], cashBalance: "0" });
  });

  it("values holdings with the latest market snapshot and separates cash", async () => {
    await create({
      type: "cash_deposit",
      grossAmount: "10000",
      occurredAt: "2026-08-01T03:00:00.000Z",
      idempotencyKey: randomUUID(),
    }).expect(201);
    await create(subscription("1.5", "1500", { feeAmount: "0.5" })).expect(201);
    await seedMarketSnapshot(database.db, instrumentId, { normalizedValues: { nav: "1100" } });

    expect(await summary()).toMatchObject({
      cashBalance: "8499.5",
      investedAmount: "1500.5",
      totalValue: "10149.5",
      unrealizedPnl: "149.5",
      holdings: [{ latestUnitPrice: "1100", currentValue: "1650", priceQuality: "valid" }],
    });
  });
});
