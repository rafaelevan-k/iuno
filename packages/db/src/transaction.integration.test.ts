import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { auditEvents, transactions } from "./schema/core.js";
import {
  createTestDatabase,
  seedTransaction,
  seedUser,
  type TestDatabase,
} from "./testing/index.js";
import { withUserTransaction } from "./transaction.js";

const traceId = "2a2f5c0e-7f0e-4d0a-9d4e-0b7f8f0c1d2e";

describe("withUserTransaction", () => {
  let database: TestDatabase;
  let userId: string;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    await database.db.execute(sql`truncate audit_events`);
  });
  afterAll(async () => {
    await database?.close();
  });

  it.each([
    ["user", true],
    ["worker", false],
  ] as const)("records a %s as the actor of an audit event", async (actorType, isOwner) => {
    await withUserTransaction(database.db, { userId, actorType, traceId }, (transaction) =>
      seedTransaction(transaction, userId));

    expect(await database.db.select().from(auditEvents)).toMatchObject([
      { userId, actorType, actorId: isOwner ? userId : null, traceId },
    ]);
  });

  it("does not leak the context into later work on the same connection", async () => {
    await withUserTransaction(database.db, { userId, actorType: "user", traceId }, async () => undefined);
    await seedTransaction(database.db, userId);

    expect(await database.db.select().from(auditEvents)).toMatchObject([
      { actorType: "system", actorId: null, traceId: null },
    ]);
  });

  it("rolls back the change together with its audit event", async () => {
    await expect(
      withUserTransaction(database.db, { userId, actorType: "user", traceId }, async (transaction) => {
        await seedTransaction(transaction, userId);
        throw new Error("Rejected");
      }),
    ).rejects.toThrow("Rejected");

    expect(await database.db.select().from(transactions)).toEqual([]);
    expect(await database.db.select().from(auditEvents)).toEqual([]);
  });
});
