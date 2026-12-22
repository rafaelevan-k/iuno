import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { ReadinessResponseSchema, PROBLEM_CODES } from "@iuno/contracts";
import {
  createDatabaseClient,
  createPortfolioRepository,
  IdempotencyRepository,
  pingDatabase,
  type DatabaseClient,
} from "@iuno/db";
import { seedInstrument } from "@iuno/db/testing";
import {
  createTestDatabaseServer,
  type TestDatabaseServer,
} from "@iuno/db/testing/server";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { PortfolioService } from "./service.js";

const LEDGER = "/v1/portfolio/transactions";
const ROUNDS = 15;

/** Two API processes, each with its own connection to one real PostgreSQL. */
describe("portfolio API under concurrent writes", () => {
  let server: TestDatabaseServer;
  let clients: DatabaseClient[] = [];
  const apps: ReturnType<typeof createApp>[] = [];
  let instrumentId: string;

  beforeAll(async () => {
    server = await createTestDatabaseServer();
    clients = [0, 1].map(() =>
      createDatabaseClient({ connectionString: server.connectionString }));
    for (const { db } of clients) {
      const repository = await createPortfolioRepository(db, { provider: "test", subject: "owner" });
      apps.push(createApp({
        config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false", RATE_LIMIT_MAX: "10000" }),
        portfolioOperations: new PortfolioService(repository),
        idempotencyStore: new IdempotencyRepository(db, repository.ownerUserId),
        checkReadiness: () => pingDatabase(db),
      }));
    }
  }, 60_000);
  beforeEach(async () => {
    // A new instrument isolates each test without touching earlier entries.
    instrumentId = (await seedInstrument(clients[0]!.db)).id;
  });
  afterAll(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await server?.close();
  }, 30_000);

  const entry = (type: string, day: number) => ({
    type,
    instrumentId,
    quantity: "1.5",
    unitPrice: "1000",
    grossAmount: "1500",
    occurredAt: `2026-08-${String(day).padStart(2, "0")}T03:00:00.000Z`,
    idempotencyKey: randomUUID(),
  });
  const create = (app: number, { idempotencyKey, ...body }: ReturnType<typeof entry>) =>
    request(apps[app]!).post(LEDGER).set("Idempotency-Key", idempotencyKey).send(body);
  const openQuantity = async () => {
    const { body } = await request(apps[0]!).get("/v1/portfolio/summary").expect(200);
    return (body.holdings as { instrument: { id: string }; quantity: string }[])
      .find((holding) => holding.instrument.id === instrumentId)?.quantity ?? "0";
  };

  it("lets only one of two simultaneous sales use the same units", async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      await create(0, entry("subscription", 1)).expect(201);
      const responses = await Promise.all([0, 1].map((app) => create(app, entry("redemption", 2))));

      expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
      expect(responses.find(({ status }) => status === 409)?.body.code)
        .toBe(PROBLEM_CODES.portfolioConflict);
      expect(await openQuantity()).toBe("0");
    }
  }, 30_000);

  it("never voids a purchase while a sale of its units is being recorded", async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const bought = await create(0, entry("subscription", 1)).expect(201);
      const [voided, sold] = await Promise.all([
        request(apps[0]!).delete(`${LEDGER}/${bought.body.id}`).set("Idempotency-Key", randomUUID()),
        create(1, entry("redemption", 2)),
      ]);

      expect([[204, 409], [409, 201]]).toContainEqual([voided!.status, sold!.status]);
      expect(await openQuantity()).toBe("0");
    }
  }, 30_000);

  it("stores a request that is sent twice at the same time once", async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const body = entry("subscription", 1);
      const responses = await Promise.all([0, 1].map((app) => create(app, body)));
      const created = responses.find(({ headers }) => headers["idempotency-replayed"] === "false");
      const other = responses.find((response) => response !== created);

      expect(created?.status).toBe(201);
      // The second request either waited long enough to replay or is told to retry.
      if (other?.status === 409) {
        expect(other.body.code).toBe(PROBLEM_CODES.idempotencyInProgress);
        expect(other.headers["retry-after"]).toBe("1");
      } else {
        expect(other?.body.id).toBe(created?.body.id);
      }
      const retried = await create(1, body).expect(201);
      expect(retried.body.id).toBe(created?.body.id);
      expect(await openQuantity()).toBe("1.5");
      await request(apps[0]!).delete(`${LEDGER}/${created?.body.id}`)
        .set("Idempotency-Key", randomUUID()).expect(204);
    }
  }, 30_000);

  it("reports readiness and turns unready when the database goes away", async () => {
    const ready = await request(apps[0]!).get("/v1/ready").expect(200);
    expect(ReadinessResponseSchema.parse(ready.body).status).toBe("ready");

    await server.close();

    const unready = await request(apps[0]!).get("/v1/ready").expect(503);
    expect(unready.body.code).toBe(PROBLEM_CODES.serviceUnavailable);
    expect(JSON.stringify(unready.body)).not.toMatch(/127\.0\.0\.1|ECONN/);
    await request(apps[0]!).get("/v1/health").expect(200);
  }, 20_000);
});
