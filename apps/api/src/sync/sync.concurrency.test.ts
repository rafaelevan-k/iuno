import { randomBytes, randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import type { SyncChangePage, SyncOperationResult } from "@iuno/contracts";
import { createDatabaseClient, type DatabaseClient } from "@iuno/db";
import { journalEntries, transactions } from "@iuno/db/schema";
import { seedUser } from "@iuno/db/testing";
import { createTestDatabaseServer, type TestDatabaseServer } from "@iuno/db/testing/server";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { browser, signedInAs } from "../testing/browser.js";

const journalKeys = [{ version: 1, key: randomBytes(32).toString("base64url") }];
const deposit = (amount: number) => ({ type: "cash_deposit", grossAmount: String(amount), occurredAt: "2026-08-01T03:00:00.000Z" });
const newDeposit = (amount: number) => ({ id: randomUUID(), entity: "transaction", entityId: randomUUID(), operation: "create", data: deposit(amount) });
const newEntry = (thesis: string) => ({ id: randomUUID(), entity: "journal_entry", entityId: randomUUID(), operation: "create", data: { thesis } });

/** Two API processes, each with its own connections to one real PostgreSQL. */
describe("synchronisation while others write", () => {
  let server: TestDatabaseServer;
  let clients: DatabaseClient[] = [];
  let apps: ReturnType<typeof createApp>[] = [];
  let userId: string;

  beforeAll(async () => {
    server = await createTestDatabaseServer();
    clients = [0, 1].map(() => createDatabaseClient({ connectionString: server.connectionString }));
  }, 180_000);
  beforeEach(async () => {
    userId = (await seedUser(clients[0]!.db)).id;
    apps = clients.map(({ db }) => createApp({
      config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false", RATE_LIMIT_MUTATION_MAX: "10000", RATE_LIMIT_READ_MAX: "10000" }),
      authenticate: signedInAs(userId),
      createUserServices: createUserServices(db, { journalKeys }),
    }));
  });
  afterAll(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await server?.close();
  }, 30_000);

  const sync = async (app: number, operations: object[]) => {
    const { body } = await browser(apps[app]!).post("/v1/sync/batch").send({ operations }).expect(200);
    return body.results as SyncOperationResult[];
  };
  const changes = async (app: number, cursor?: string) =>
    (await browser(apps[app]!).get("/v1/sync/changes").query({ limit: 100, ...(cursor === undefined ? {} : { cursor }) }).expect(200)).body as SyncChangePage;

  it("applies a batch once that arrives several times at the same moment", async () => {
    const batch = Array.from({ length: 10 }, (_, index) => index % 2 === 0 ? newDeposit(1000 + index) : newEntry(`Catatan ${index}`));
    const answers = await Promise.all([0, 1, 0, 1].map((app) => sync(app, batch)));
    for (const answer of answers) expect(answer).toEqual(batch.map(({ id, entityId }) => ({ id, status: "completed", outcome: "applied", entityId, version: 1 })));
    const { db } = clients[0]!;
    expect(await db.select().from(transactions).where(eq(transactions.userId, userId))).toHaveLength(5);
    expect(await db.select().from(journalEntries).where(eq(journalEntries.userId, userId))).toHaveLength(5);
  });

  it("lets only one of two devices change the same version unasked", async () => {
    const money = newDeposit(1000);
    await sync(0, [money]);
    const change = (amount: number) => ({ ...money, id: randomUUID(), operation: "update", base: { version: 1, data: money.data }, data: deposit(amount) });
    for (let round = 0; round < 10; round += 1) {
      const added = newDeposit(1000);
      await sync(0, [added]);
      const results = (await Promise.all([0, 1].map((app) => sync(app, [{ ...change(2000 + app), entityId: added.entityId }])))).flat();
      expect(results.map(({ status }) => status).sort()).toEqual(["completed", "conflict"]);
    }
  }, 30_000);

  it("never hides a change from a device that asks while others are being stored", async () => {
    const seen = new Set<string>();
    let cursor: string | undefined;
    let writing = true;
    const read = async () => {
      const page = await changes(1, cursor);
      for (const { entityId } of page.items) seen.add(entityId);
      cursor = page.cursor;
      return page.hasMore;
    };
    const written: string[] = [];
    const write = async (app: number, kind: number) => {
      for (let index = 0; index < 25; index += 1) {
        const [path, body] = kind === 0 ? ["/v1/portfolio/transactions", deposit(index + 1)] as const : ["/v1/journal", { thesis: `Catatan ${index}` }] as const;
        written.push((await browser(apps[app]!).post(path).set("Idempotency-Key", randomUUID()).send(body).expect(201)).body.id as string);
      }
    };
    const reader = (async () => { while (writing) await read(); })();
    // The ledger and the journal have locks of their own, so these really overlap.
    await Promise.all([write(0, 0), write(1, 1), write(0, 1), write(1, 0)]);
    writing = false;
    await reader;
    while (await read());
    expect(seen.size).toBe(100);
    expect([...seen].sort()).toEqual([...written].sort());
  }, 60_000);
});
