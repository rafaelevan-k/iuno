import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { idempotencyRecords } from "../schema/core.js";
import { createTestDatabase, seedUser, type TestDatabase } from "../testing/index.js";
import {
  deleteExpiredIdempotencyRecords,
  IdempotencyRepository,
} from "./idempotency.js";

const request = {
  key: "7a0f2f0e-54b0-4a86-a8a7-0a7c0f6b8d11",
  method: "POST",
  route: "/v1/portfolio/transactions",
  payloadHash: "hash",
};
const response = { status: 201, headers: { ETag: '"1"' }, body: { id: "x" } };

describe("IdempotencyRepository", () => {
  let database: TestDatabase;
  let store: IdempotencyRepository;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    store = new IdempotencyRepository(database.db, (await seedUser(database.db)).id);
  });
  afterAll(async () => {
    await database?.close();
  });

  async function claim() {
    const result = await store.claim(request);
    if (result.state !== "claimed") throw new Error(`Unexpected state: ${result.state}`);
    return result.claimId;
  }
  const expireAll = () => database.db.execute(sql`update idempotency_records set expires_at = now()`);

  it("reports a running request and then replays its response", async () => {
    const claimId = await claim();
    expect(await store.claim(request)).toEqual({ state: "in_progress" });
    await store.complete(claimId, response);
    expect(await store.claim(request)).toEqual({ state: "completed", response });
  });

  it("detects a key that is reused for anything else", async () => {
    await store.complete(await claim(), response);
    for (const change of [{ payloadHash: "other" }, { method: "PUT" }, { route: "/v1/other" }]) {
      expect(await store.claim({ ...request, ...change })).toEqual({ state: "mismatch" });
    }
  });

  it("frees the key after a failure and keeps keys of other users apart", async () => {
    await store.release(await claim());
    await claim();
    const stranger = new IdempotencyRepository(database.db, (await seedUser(database.db)).id);
    expect(await stranger.claim(request)).toMatchObject({ state: "claimed" });
  });

  it("lets an abandoned claim be taken over without obeying its old holder", async () => {
    const abandoned = await claim();
    await expireAll();
    await claim();
    await store.complete(abandoned, response);
    await store.release(abandoned);
    expect(await store.claim(request)).toEqual({ state: "in_progress" });
  });

  it("keeps a response for 24 hours and then deletes it", async () => {
    await store.complete(await claim(), response);
    const [lifetime] = await database.db
      .select({ hours: sql<number>`round(extract(epoch from expires_at - now()) / 3600)::int` })
      .from(idempotencyRecords);
    expect(lifetime?.hours).toBe(24);

    expect(await deleteExpiredIdempotencyRecords(database.db)).toBe(0);
    await expireAll();
    expect(await deleteExpiredIdempotencyRecords(database.db)).toBe(1);
    expect(await database.db.select().from(idempotencyRecords)).toEqual([]);
  });
});
