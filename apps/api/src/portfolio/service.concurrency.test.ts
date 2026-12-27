import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { ReadinessResponseSchema, PROBLEM_CODES } from "@iuno/contracts";
import {
  pingDatabase,
  type DatabaseClient,
} from "@iuno/db";
import { seedInstrument, seedUser } from "@iuno/db/testing";
import {
  createTestDatabaseServer,
  type TestDatabaseServer,
} from "@iuno/db/testing/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { browser, signedInAs } from "../testing/browser.js";
import { recordDailyValues } from "./snapshots.js";

const LEDGER = "/v1/portfolio/transactions";
const ROUNDS = 15;

/** Two API processes, each with its own connection to one real PostgreSQL. */
describe("portfolio API under concurrent writes", () => {
  let server: TestDatabaseServer;
  let owner: DatabaseClient;
  const apps: ReturnType<typeof createApp>[] = [];
  let instrumentId: string;
  let userId: string;

  beforeAll(async () => {
    server = await createTestDatabaseServer();
    owner = server.connect("iuno_owner");
    const user = await seedUser(owner.db);
    userId = user.id;
    for (const { db, forUser } of [server.connect("iuno_api"), server.connect("iuno_api")]) {
      apps.push(createApp({
        config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false", RATE_LIMIT_MUTATION_MAX: "10000" }),
        authenticate: signedInAs(user.id),
        createUserServices: createUserServices(forUser),
        checkReadiness: () => pingDatabase(db),
      }));
    }
  }, 180_000);
  beforeEach(async () => {
    // A new instrument isolates each test without touching earlier entries.
    instrumentId = (await seedInstrument(owner.db)).id;
  });
  afterAll(async () => {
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
    browser(apps[app]!).post(LEDGER).set("Idempotency-Key", idempotencyKey).send(body);
  const openQuantity = async () => {
    const { body } = await browser(apps[0]!).get("/v1/portfolio/summary").expect(200);
    return (body.holdings as { instrument: { id: string }; quantity: string }[])
      .find((holding) => holding.instrument.id === instrumentId)?.quantity ?? "0";
  };

  it("records each daily value once when two workers do it at the same time", async () => {
    await create(0, entry("subscription", 1)).expect(201);
    const now = new Date("2026-08-20T12:00:00.000Z");
    const workers = [server.connect("iuno_worker"), server.connect("iuno_worker")];
    const results = await Promise.all([workers[0], workers[1], workers[0], workers[1]].map((worker) => recordDailyValues(worker!.db, userId, { traceId: "test", now })));
    expect(results.map(({ added }) => added).sort()).toEqual([0, 0, 0, 19]);
  });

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
        browser(apps[0]!).delete(`${LEDGER}/${bought.body.id}`).set("Idempotency-Key", randomUUID()),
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
      await browser(apps[0]!).delete(`${LEDGER}/${created?.body.id}`)
        .set("Idempotency-Key", randomUUID()).expect(204);
    }
  }, 30_000);

  it("adds an import once when two requests commit it at the same time", async () => {
    const post = (app: number, path: string, body: object) => browser(apps[app]!).post(path).set("Idempotency-Key", randomUUID()).send(body);
    for (let round = 1; round <= ROUNDS; round += 1) {
      const { body: batch } = await post(0, "/v1/imports/transactions/preview", {
        fileName: "riwayat.csv",
        content: `Tanggal;Jenis;Nominal\n01/07/2026;Setoran;${900_000 + round}`,
        format: { numberFormat: "id", dateFormat: "DD/MM/YYYY", columns: { date: "Tanggal", type: "Jenis", grossAmount: "Nominal" } },
      }).expect(201);
      const responses = await Promise.all([0, 1].map((app) => post(app, "/v1/imports/transactions/commit", { importId: batch.id })));
      expect(responses.map(({ status }) => status)).toEqual([200, 200]);
      expect(responses[0]?.body).toEqual(responses[1]?.body);

      const undone = await Promise.all([0, 1].map((app) => post(app, `/v1/imports/${batch.id}/rollback`, {})));
      expect(undone.map(({ status }) => status)).toEqual([200, 200]);
      const { body } = await browser(apps[0]!).get(`/v1/portfolio/transactions?from=2026-07-01&to=2026-07-01&status=all&limit=100`).expect(200);
      expect((body.items as { grossAmount: string }[]).filter(({ grossAmount }) => Number(grossAmount) === 900_000 + round)).toHaveLength(1);
    }
  }, 60_000);

  it("reports readiness and turns unready when the database goes away", async () => {
    const ready = await browser(apps[0]!).get("/v1/ready").expect(200);
    expect(ReadinessResponseSchema.parse(ready.body).status).toBe("ready");

    await server.close();

    const unready = await browser(apps[0]!).get("/v1/ready").expect(503);
    expect(unready.body.code).toBe(PROBLEM_CODES.serviceUnavailable);
    expect(JSON.stringify(unready.body)).not.toMatch(/127\.0\.0\.1|ECONN/);
    await browser(apps[0]!).get("/v1/health").expect(200);
  }, 20_000);
});
