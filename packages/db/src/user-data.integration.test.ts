import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { DataExportRepository, deleteExpiredDataExports, UserSettingsRepository } from "./repositories/index.js";
import { authAccounts, authPasskeys, dataExportParts, dataExports, pushSubscriptions, users } from "./schema/index.js";
import { createTestDatabase, listTablesOfUsers, seedInstrument, seedMarketSnapshot, seedRecommendation, seedSession, seedTransaction, seedUser, type TestDatabase } from "./testing/index.js";
import { EXPORT_DECISIONS, readUserData } from "./user-data.js";

describe("what an export consists of", () => {
  let database: TestDatabase;
  let userId: string;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
  });
  afterAll(() => database?.close());

  /** Tables about a user that nobody decided about. */
  const findForgotten = async () =>
    (await listTablesOfUsers(database.db)).filter((name) => !EXPORT_DECISIONS.leftOut.has(name) && (!EXPORT_DECISIONS.exported.includes(name) || EXPORT_DECISIONS.shared.includes(name)));

  // When this fails: add the new table to `EXPORTED` in user-data.ts, or to `LEFT_OUT` with the reason.
  it("has every table with data about a user", async () => {
    expect(await findForgotten()).toEqual([]);
    const { rows } = await database.db.execute(sql`select tablename as name from pg_tables where schemaname = 'public'`) as unknown as { rows: { name: string }[] };
    expect(rows.map(({ name }) => name).sort()).toEqual([...EXPORT_DECISIONS.exported, ...EXPORT_DECISIONS.leftOut.keys()].sort());
  });

  it("notices a new table, also when that is only a part of another one", async () => {
    await database.db.execute(sql`create table public.new_notes (id uuid primary key, owner uuid references public.users (id))`);
    await database.db.execute(sql`create table public.new_note_lines (note_id uuid references public.new_notes (id))`);
    try {
      expect(await findForgotten()).toEqual(["new_note_lines", "new_notes"]);
    } finally {
      await database.db.execute(sql`drop table public.new_note_lines, public.new_notes`);
    }
  });

  it("has only what is about this user, without the secrets", async () => {
    const other = await seedUser(database.db);
    const session = await seedSession(database.db, userId, { ipAddress: "203.0.113.7" });
    const otherSession = await seedSession(database.db, other.id);
    await database.db.insert(authAccounts).values({ userId: session.userId, accountId: "a", providerId: "credential", password: "secret-hash", accessToken: "secret-token" });
    await database.db.insert(authPasskeys).values({ userId: session.userId, name: "HP", publicKey: "secret-key", credentialID: "secret-id", counter: 0, deviceType: "multiDevice", backedUp: true });
    await database.db.insert(pushSubscriptions).values({ userId, endpoint: "https://push.example.com/1", p256dh: "secret-p256dh", auth: "secret-auth" });
    for (const id of [userId, other.id]) {
      await seedTransaction(database.db, id);
      await seedRecommendation(database.db, id);
    }
    const instrument = await seedInstrument(database.db);
    await seedMarketSnapshot(database.db, instrument.id, { normalizationVersion: "manual@1", source: "typed" });
    await seedMarketSnapshot(database.db, instrument.id, { normalizationVersion: "eodhd@1", source: "provider" });

    const data = Object.fromEntries((await readUserData(database.db, userId)).map(({ name, rows }) => [name, rows]));
    expect(data).toMatchObject({
      users: [{ id: userId }], auth_users: [{ id: session.userId }], auth_sessions: [{ id: session.id, ipAddress: "203.0.113.7" }], auth_accounts: [{ providerId: "credential" }], auth_passkeys: [{ name: "HP" }],
      push_subscriptions: [{ endpoint: "https://push.example.com/1" }], transactions: [{ userId, grossAmount: "250000.00" }], recommendations: [{ userId }], recommendation_requests: [{ userId }],
      instruments: [{ id: instrument.id }], market_snapshots: [{ source: "typed" }],
    });
    const text = JSON.stringify(data);
    expect(text).not.toContain("secret");
    for (const theirs of [session.token, other.id, otherSession.id, otherSession.userId]) expect(text).not.toContain(theirs);
    expect(data.audit_events?.length).toBeGreaterThan(0);
  });

  it("gives the columns of a table without rows too", async () => {
    const goals = (await readUserData(database.db, userId)).find(({ name }) => name === "goals");
    expect(goals).toMatchObject({ rows: [], columns: expect.arrayContaining([{ name: "name", isDecimal: false }, { name: "targetAmount", isDecimal: true }]) });
  });

  describe("DataExportRepository", () => {
    const trace = { traceId: "test" };
    const file = { parts: [Buffer.from([0, 1, 255]), Buffer.from("dua")], sizeBytes: 6, keyVersion: 1 };
    let exports: DataExportRepository;
    let sessionId: string;
    beforeEach(async () => {
      exports = new DataExportRepository(database.db, userId);
      sessionId = (await seedSession(database.db, userId)).id;
    });

    it("keeps one per session, and replaces it only once it is over", async () => {
      const first = await exports.request(sessionId, trace);
      expect((await exports.request(sessionId, trace)).id).toBe(first.id);
      expect((await exports.request((await seedSession(database.db, userId)).id, trace)).id).not.toBe(first.id);
      expect(await exports.complete(first.id, file, trace)).toBe(true);
      expect(Buffer.from(await exports.readPart(first.id, 0) ?? [])).toEqual(file.parts[0]);
      expect(await exports.complete(first.id, file, trace)).toBe(false);
      expect(await exports.findOfSession(sessionId)).toMatchObject({ status: "ready", sizeBytes: 6, partCount: 2, keyVersion: 1 });

      const second = await exports.request(sessionId, trace);
      expect(second).toMatchObject({ status: "queued", sizeBytes: null });
      expect(await exports.readPart(first.id, 0)).toBeUndefined();
      await exports.fail(second.id, trace);
      expect(await exports.find(second.id)).toMatchObject({ status: "failed" });
      expect(await exports.complete(first.id, file, trace)).toBe(false);
    });

    it("lets nobody else in", async () => {
      const { id } = await exports.request(sessionId, trace);
      await exports.complete(id, file, trace);
      const other = new DataExportRepository(database.db, (await seedUser(database.db)).id);
      expect(await other.find(id)).toBeUndefined();
      expect(await other.findOfSession(sessionId)).toBeUndefined();
      expect(await other.readPart(id, 0)).toBeUndefined();
    });

    it("disappears with the session", async () => {
      await exports.complete((await exports.request(sessionId, trace)).id, file, trace);
      await database.db.execute(sql`delete from auth_sessions where id = ${sessionId}`);
      expect(await database.db.$count(dataExports)).toBe(0);
      expect(await database.db.$count(dataExportParts)).toBe(0);
    });

    it("removes the file after a day, and the trace of it when the user no longer wants to keep that", async () => {
      const age = async (days: number) => {
        const session = await seedSession(database.db, userId);
        const { id } = await exports.request(session.id, trace);
        await exports.complete(id, file, trace);
        await database.db.execute(sql`update data_exports set requested_at = now() - make_interval(days => ${days}::integer), expires_at = now() + interval '1 day' - make_interval(days => ${days}::integer) where id = ${id}`);
        return id;
      };
      const [fresh, old, older] = [await age(0), await age(3), await age(8)];
      expect(await deleteExpiredDataExports(database.db, 7)).toBe(2);
      expect(await exports.readPart(fresh, 0)).toBeDefined();
      expect(await exports.readPart(old, 0)).toBeUndefined();
      expect(await exports.find(old)).toBeDefined();
      expect(await exports.find(older)).toBeUndefined();
      await new UserSettingsRepository(database.db, userId).save({
        maxAssetClassExposure: {}, maxIssuerExposure: "10", excludedInstrumentIds: [], excludedIssuers: [], cashBuffer: "0", aiEnabled: true, aiModel: null, aiBackupModel: null, monthlyAiBudget: "1", retentionDays: { exports: 1 }, behaviorSignals: {},
      });
      expect(await deleteExpiredDataExports(database.db, 7)).toBe(0);
      expect(await exports.find(old)).toBeUndefined();
      expect(await exports.find(fresh)).toBeDefined();
    });
  });

  it("stays out of reach of the roles of Supabase", async () => {
    for (const role of ["anon", "authenticated"]) {
      await expect(database.db.transaction(async (transaction) => {
        await transaction.execute(sql.raw(`set local role ${role}`));
        await transaction.select().from(dataExportParts);
      })).rejects.toThrow();
    }
    expect(await database.db.$count(users)).toBe(1);
  });
});
