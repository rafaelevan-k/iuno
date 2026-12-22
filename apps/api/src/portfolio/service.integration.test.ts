import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import {
  PortfolioSummarySchema,
  PortfolioTransactionSchema,
  PROBLEM_CODES,
} from "@iuno/contracts";
import { createPortfolioRepository, IdempotencyRepository } from "@iuno/db";
import { auditEvents, idempotencyRecords, instruments, transactions } from "@iuno/db/schema";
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
  let ownerUserId: string;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    const repository = await createPortfolioRepository(database.db, {
      provider: "test",
      subject: "owner",
    });
    ownerUserId = repository.ownerUserId;
    app = createApp({
      config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
      portfolioOperations: new PortfolioService(repository),
      idempotencyStore: new IdempotencyRepository(database.db, repository.ownerUserId),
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
  const create = ({ idempotencyKey, ...body }: { idempotencyKey: string } & Record<string, unknown>) =>
    request(app).post(LEDGER).set("Idempotency-Key", idempotencyKey).send(body);
  /** `put` or `delete` on one entry, with a new key unless one is given. */
  const change = (method: "put" | "delete", id: string, key: string = randomUUID()) =>
    request(app)[method](`${LEDGER}/${id}`).set("Idempotency-Key", key);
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
    const replayed = await create(body).expect(201);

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
    const corrected = await change("put", body.id).send({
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

  it("records a fund at a four-decimal NAV through staged buys and a redemption", async () => {
    const first = await create(subscription("131.2804", "200000", { unitPrice: "1523.4567" })).expect(201);
    expect(first.body).toMatchObject({ unitPrice: "1523.4567", grossAmount: "200000" });
    await create(subscription("130.7094", "200000", {
      unitPrice: "1530.1122",
      occurredAt: "2026-08-03T03:00:00.000Z",
    })).expect(201);
    await create(subscription("65.6402", "101000", {
      type: "redemption",
      unitPrice: "1538.6911",
      occurredAt: "2026-08-04T03:00:00.000Z",
    })).expect(201);
    await seedMarketSnapshot(database.db, instrumentId, { normalizedValues: { nav: "1540.1234" } });

    // Cost follows the money paid: 400.000 minus half of the first lot.
    // Value is 196.3496 × 1540.1234 = 302402.6135...
    expect((await summary()).holdings[0]).toMatchObject({
      quantity: "196.3496",
      costBasis: "300000",
      averageUnitCost: "1527.8869934",
      latestUnitPrice: "1540.1234",
      currentValue: "302402.61",
      realizedPnl: "1000",
      priceQuality: "valid",
    });
  });

  it("rejects a gross amount that units and NAV cannot explain", async () => {
    const response = await create(subscription("131.2804", "20000", { unitPrice: "1523.4567" })).expect(400);
    expect(response.body.code).toBe(PROBLEM_CODES.validationError);
    expect((await summary()).transactionCount).toBe(0);
  });

  it("never values a holding with an invalid or unreadable snapshot", async () => {
    await create(subscription("1.5", "1500")).expect(201);
    await seedMarketSnapshot(database.db, instrumentId, { qualityStatus: "invalid", normalizedValues: { nav: "9999" } });
    const unavailable = { latestUnitPrice: "1000", currentValue: "1500", priceAsOf: null, priceQuality: "unavailable" };
    expect((await summary()).holdings[0]).toMatchObject(unavailable);

    await seedMarketSnapshot(database.db, instrumentId, {
      asOf: new Date("2026-08-04T10:00:00Z"),
      normalizedValues: { nav: "n/a" },
    });
    expect((await summary()).holdings[0]).toMatchObject(unavailable);
  });

  it("replays a correction even though its If-Match is outdated by then", async () => {
    const { body, headers } = await create(subscription("1.5", "1500")).expect(201);
    expect(headers.etag).toBe('"1"');
    const { idempotencyKey: key, ...correction } = subscription("2", "2000");
    const correct = () => change("put", body.id, key).set("If-Match", '"1"').send(correction);

    const first = await correct().expect(200);
    const retried = await correct().expect(200);

    expect(first.headers).toMatchObject({ etag: '"2"', "idempotency-replayed": "false" });
    expect(retried.headers).toMatchObject({ etag: '"2"', "idempotency-replayed": "true" });
    expect(retried.body).toEqual(first.body);
    expect(first.body.version).toBe(2);
  });

  it("rejects changes based on an older version and leaves the entry alone", async () => {
    const { body } = await create(subscription("1.5", "1500")).expect(201);
    const { idempotencyKey: _key, ...correction } = subscription("2", "2000");
    void _key;
    await change("put", body.id).set("If-Match", '"1"').send(correction).expect(200);

    for (const stale of ['"1"', 'W/"2"', '"0", "1"', "2"]) {
      const response = await change("put", body.id).set("If-Match", stale).send(correction).expect(412);
      expect(response.body.code).toBe(PROBLEM_CODES.preconditionFailed);
    }
    await change("delete", body.id).set("If-Match", '"1"').expect(412);

    const current = await request(app).get(`${LEDGER}/${body.id}`).expect(200);
    expect(current.headers.etag).toBe('"2"');
    expect(current.body).toMatchObject({ version: 2, quantity: "2", voidedAt: null });
    await change("put", body.id).set("If-Match", "*").send(correction).expect(200);
    await change("delete", body.id).set("If-Match", '"1", "3"').expect(204);
  });

  it("replays a cancellation and ties a key to one entry and method", async () => {
    const [first, second] = [
      await create(subscription("1", "1000")).expect(201),
      await create(subscription("2", "2000")).expect(201),
    ];
    const key = randomUUID();
    await change("delete", first.body.id, key).expect(204);
    const replayed = await change("delete", first.body.id, key).expect(204);
    expect(replayed.headers["idempotency-replayed"]).toBe("true");

    const conflict = await change("delete", second.body.id, key).expect(409);
    expect(conflict.body.code).toBe(PROBLEM_CODES.idempotencyConflict);
    expect((await summary()).transactionCount).toBe(1);
  });

  it("frees the key of a rejected change so that a retry can succeed", async () => {
    const sale = subscription("1", "1000", { type: "redemption", occurredAt: "2026-08-03T03:00:00.000Z" });
    await create(sale).expect(409);
    await create(subscription("1", "1000")).expect(201);
    const retried = await create(sale).expect(201);
    expect(retried.headers["idempotency-replayed"]).toBe("false");
  });

  it("still recognizes a create whose stored response has expired", async () => {
    const body = subscription("1", "1000");
    const created = await create(body).expect(201);
    await database.db.delete(idempotencyRecords);
    const repeated = await create(body).expect(200);
    expect(repeated.headers["idempotency-replayed"]).toBe("true");
    expect(repeated.body.id).toBe(created.body.id);
  });

  it("requires a valid key on every mutation", async () => {
    const { idempotencyKey: _key, ...body } = subscription("1", "1000");
    void _key;
    const { body: entry } = await create(subscription("1", "1000")).expect(201);
    const missing = [
      request(app).post(LEDGER).send(body),
      request(app).post(LEDGER).set("Idempotency-Key", "not-a-uuid").send(body),
      request(app).put(`${LEDGER}/${entry.id}`).send(body),
      request(app).delete(`${LEDGER}/${entry.id}`),
    ];
    for (const attempt of missing) {
      const response = await attempt.expect(400);
      expect(response.body.errors[0].path).toEqual(["headers", "idempotency-key"]);
    }
    expect((await summary()).transactionCount).toBe(1);
  });

  it("audits every change with the user and the request id", async () => {
    const traceIds = [randomUUID(), randomUUID(), randomUUID()] as const;
    const created = await create(subscription("1.5", "1500")).set("X-Request-Id", traceIds[0]).expect(201);
    expect(created.headers["x-request-id"]).toBe(traceIds[0]);
    const { idempotencyKey: _key, ...correction } = subscription("2", "2000");
    void _key;
    await change("put", created.body.id).set("X-Request-Id", traceIds[1]).send(correction).expect(200);
    await change("delete", created.body.id).set("X-Request-Id", traceIds[2]).expect(204);
    // Without a supplied id, the generated one is used.
    const generated = await create(subscription("1", "1000")).expect(201);

    const events = (await database.db.select().from(auditEvents).orderBy(auditEvents.occurredAt))
      .filter(({ entityType }) => entityType === "transactions");
    expect(events.map(({ actorType, actorId, action, traceId }) => ({ actorType, actorId, action, traceId }))).toEqual(
      [["insert", traceIds[0]], ["update", traceIds[1]], ["update", traceIds[2]], ["insert", generated.headers["x-request-id"]]]
        .map(([action, traceId]) => ({ actorType: "user", actorId: ownerUserId, action, traceId })),
    );
  });

  it("keeps nothing from a rejected entry, including its new instrument", async () => {
    await create({
      ...subscription("1", "1000", { type: "redemption" }),
      instrumentId: undefined,
      instrument: { externalId: "manual:orphan", assetClass: "equity", name: "Orphan", issuerOrManager: "Dicatat manual" },
    }).expect(409);

    const stored = await database.db.select().from(instruments);
    expect(stored.map(({ id }) => id)).toEqual([instrumentId]);
  });

  it("calculates from the whole ledger, however long it is", async () => {
    const deposits = Array.from({ length: 10_001 }, () => ({
      userId: ownerUserId,
      type: "cash_deposit",
      grossAmount: "1",
      cashAmount: "1",
      occurredAt: new Date("2026-08-01T03:00:00.000Z"),
      idempotencyKey: randomUUID(),
      metadata: {},
    }));
    for (let start = 0; start < deposits.length; start += 2_000) {
      await database.db.insert(transactions).values(deposits.slice(start, start + 2_000));
    }
    expect(await summary()).toMatchObject({ transactionCount: 10_001, cashBalance: "10001" });
  }, 20_000);

  it("rejects overselling and protects lots that later sales use", async () => {
    const bought = await create(subscription("1.5", "1500")).expect(201);
    const later = { type: "redemption", occurredAt: "2026-08-03T03:00:00.000Z" };

    const oversold = await create(subscription("1.6", "1600", later)).expect(409);
    expect(oversold.body.code).toBe(PROBLEM_CODES.portfolioConflict);

    const sold = await create(subscription("0.5", "500", later)).expect(201);
    await change("delete", bought.body.id).expect(409);

    await change("delete", sold.body.id).expect(204);
    await change("delete", bought.body.id).expect(204);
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
