import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { createTestDatabase, seedUser, type TestDatabase } from "@iuno/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "./app.js";
import { createUserServices } from "./http/user-services.js";
import { browser } from "./testing/browser.js";

const LEDGER = "/v1/portfolio/transactions";
const DEPOSIT = { type: "cash_deposit", grossAmount: "250000", occurredAt: "2026-08-02T03:00:00.000Z" };

describe("two users of one API process", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let userA: string;
  let userB: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    userA = (await seedUser(database.db)).id;
    userB = (await seedUser(database.db)).id;
    app = createApp({
      config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
      authenticate: async (request) => ({ id: request.get("X-Test-User") ?? "", sessionId: "00000000-0000-4000-8000-000000000000", signedInAt: new Date() }),
      createUserServices: createUserServices(database.forUser),
    });
  }, 30_000);
  afterAll(async () => {
    await database?.close();
  });

  const as = (user: string) => browser(app).set("X-Test-User", user);
  const deposit = (user: string, key: string = randomUUID(), body: object = DEPOSIT) =>
    as(user).post(LEDGER).set("Idempotency-Key", key).send(body);

  it("cannot read or change each other's entries", async () => {
    const { body: entry } = await deposit(userA).expect(201);
    const path = `${LEDGER}/${entry.id}`;

    await as(userB).get(path).expect(404);
    expect((await as(userB).get(LEDGER).expect(200)).body.items).toEqual([]);
    expect((await as(userB).get("/v1/portfolio/summary").expect(200)).body)
      .toMatchObject({ transactionCount: 0, cashBalance: "0" });
    await as(userB).put(path).set("Idempotency-Key", randomUUID()).set("If-Match", '"1"')
      .send({ ...DEPOSIT, grossAmount: "1" }).expect(404);
    await as(userB).delete(path).set("Idempotency-Key", randomUUID()).expect(404);

    expect((await as(userA).get(path).expect(200)).body)
      .toEqual({ ...entry, history: [{ action: "created", actor: "user", occurredAt: entry.createdAt }] });
  });

  it("cannot get each other's stored responses through the same key", async () => {
    const key = randomUUID();
    const first = await deposit(userA, key).expect(201);
    const second = await deposit(userB, key).expect(201);

    expect(second.headers["idempotency-replayed"]).toBe("false");
    expect(second.body.id).not.toBe(first.body.id);
    expect((await deposit(userA, key).expect(201)).body.id).toBe(first.body.id);
  });

  it("keeps simultaneous requests apart", async () => {
    const counts = await Promise.all(Array.from({ length: 20 }, async (_, index) => {
      const user = index % 2 ? userA : userB;
      return [user, (await as(user).get(LEDGER).expect(200)).body.items.length as number] as const;
    }));
    for (const [user, count] of counts) expect(count).toBe(user === userA ? 2 : 1);
  });
});
