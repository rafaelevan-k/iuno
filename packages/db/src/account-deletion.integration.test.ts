import { sql, type SQL } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { IunoDatabase } from "./client.js";
import { AccountDeletionRepository, listDueAccountDeletions, purgeAccount } from "./repositories/index.js";
import { accountDeletions, authSessions, pushSubscriptions } from "./schema/index.js";
import { createTestDatabase, listTablesOfUsers, seedEverythingOfUser, seedSession, seedUser, type TestDatabase } from "./testing/index.js";

const trace = { traceId: "test" };

describe("deleting an account", () => {
  let database: TestDatabase;
  let db: IunoDatabase;

  beforeAll(async () => {
    database = await createTestDatabase();
    db = database.db;
  }, 60_000);
  beforeEach(() => database.reset());
  afterAll(() => database?.close());

  const read = async <Row>(query: SQL) => ((await db.execute(query)) as unknown as { rows: Row[] }).rows;
  /** Every row of every table, as text. */
  async function readEverything(): Promise<Record<string, string[]>> {
    const tables = await read<{ name: string }>(sql`select tablename as name from pg_tables where schemaname = 'public' order by tablename`);
    const all: Record<string, string[]> = {};
    for (const { name } of tables) all[name] = (await read<{ row: string }>(sql`select to_jsonb(t)::text as row from ${sql.identifier(name)} as t order by 1`)).map(({ row }) => row);
    return all;
  }
  /** Lets the time pass in which the user may still call it off. */
  const waitAWeek = (userId: string) => db.execute(sql`update account_deletions set requested_at = requested_at - interval '8 days', scheduled_for = scheduled_for - interval '8 days' where user_id = ${userId}`);
  const planned = async (userId: string) => (await new AccountDeletionRepository(db, userId).find())!;

  it("leaves no row about the user in any table, and everything of others as it was", async () => {
    const other = await seedEverythingOfUser(db);
    const before = await readEverything();
    const { userId, accountId, email } = await seedEverythingOfUser(db);
    await waitAWeek(userId);
    const full = await readEverything();
    // When this fails: add the table to `seedEverythingOfUser`, and to `iuno_purge_account` if it is immutable.
    for (const table of await listTablesOfUsers(db)) expect(full[table]?.length, table).toBeGreaterThan(before[table]?.length ?? 0);

    const { id } = await planned(userId);
    expect(await listDueAccountDeletions(db)).toEqual([id]);
    expect(await purgeAccount(db, id)).toBe(true);
    const after = await readEverything();

    const everything = JSON.stringify(after);
    for (const trace of [userId, accountId, email]) expect(everything).not.toContain(trace);
    for (const table of await listTablesOfUsers(db)) {
      if (table === "account_deletions" || table === "audit_events") continue;
      expect(after[table], table).toEqual(before[table]);
    }
    // Nothing of the other one is missing or different, and the audit trail did not grow by the purge itself.
    for (const [table, rows] of Object.entries(before)) expect(after[table], table).toEqual(expect.arrayContaining(rows));
    expect(everything).toContain(other.userId);
    // What everyone shares stays, but no longer says who added it.
    const left = after.audit_events?.filter((row) => !before.audit_events?.includes(row)).map((row) => JSON.parse(row) as object);
    expect(left).toEqual([expect.objectContaining({ entity_type: "instruments", action: "insert", user_id: null, actor_id: null })]);
    expect(after.instruments).toEqual(full.instruments);
  });

  it("keeps a proof that says nothing about whose account it was", async () => {
    const { userId } = await seedEverythingOfUser(db);
    await waitAWeek(userId);
    const { id, requestedAt, scheduledFor } = await planned(userId);
    await purgeAccount(db, id);
    expect(await db.select().from(accountDeletions)).toEqual([{ id, userId: null, requestedAt, scheduledFor, deletedAt: expect.any(Date) }]);
    expect(await listDueAccountDeletions(db)).toEqual([]);
    expect(await purgeAccount(db, id)).toBe(false);
  });

  it("works for somebody who never signed in", async () => {
    const { id: userId } = await seedUser(db);
    await new AccountDeletionRepository(db, userId).request(7, trace);
    await waitAWeek(userId);
    expect(await purgeAccount(db, (await planned(userId)).id)).toBe(true);
    expect(await read(sql`select from users`)).toEqual([]);
  });

  it("does nothing before it is due, whoever asks", async () => {
    const { userId } = await seedEverythingOfUser(db);
    const before = await readEverything();
    const { id } = await planned(userId);
    expect(await listDueAccountDeletions(db)).toEqual([]);
    expect(await purgeAccount(db, id)).toBe(false);
    expect(await readEverything()).toEqual(before);
    // The time to change one's mind cannot be made shorter either.
    await expect(db.update(accountDeletions).set({ scheduledFor: sql`now()` })).rejects.toMatchObject({ cause: { code: "23514" } });
  });

  it("is only for the worker", async () => {
    const { userId } = await seedEverythingOfUser(db);
    await waitAWeek(userId);
    const { id } = await planned(userId);
    // The first one is the owner of the tables. That the API cannot either is in roles.integration.test.ts.
    for (const role of [undefined, "anon", "authenticated", "service_role"]) {
      await expect(db.transaction(async (transaction) => {
        if (role !== undefined) await transaction.execute(sql`set local role ${sql.identifier(role)}`);
        await transaction.execute(sql`select public.iuno_purge_account(${id})`);
      }), role).rejects.toMatchObject({ cause: { code: "42501" } });
    }
    // Nobody can become the role that may pass the triggers.
    await expect(db.execute(sql`set role iuno_purger`)).rejects.toMatchObject({ cause: { code: "42501" } });
    // And the worker can do nothing else with it.
    await expect(db.transaction(async (transaction) => {
      await transaction.execute(sql`set local role iuno_worker`);
      await transaction.execute(sql`delete from audit_events`);
    })).rejects.toMatchObject({ cause: { code: "42501" } });
    expect(await purgeAccount(db, id)).toBe(true);
  });

  it("leaves what is immutable as it was for everybody else", async () => {
    const tables = await listTablesOfUsers(db);
    const guarded = (await read<{ table: string; updates: boolean; deletes: boolean }>(sql`
      select tgrelid::regclass::text as table, bool_or(tgtype & 16 > 0) as updates, bool_or(tgtype & 8 > 0) as deletes from pg_trigger
      where tgname like '%_are_immutable' group by 1 order by 1
    `)).filter(({ table }) => tables.includes(table));
    expect(guarded.map(({ table }) => table)).toEqual(expect.arrayContaining(["audit_events", "consents", "decision_logs", "recommendations", "risk_assessments"]));
    await seedEverythingOfUser(db);
    const check = async () => {
      for (const { table, updates, deletes } of guarded) {
        const [column] = await read<{ name: string }>(sql`select column_name as name from information_schema.columns where table_schema = 'public' and table_name = ${table} and data_type in ('text', 'numeric', 'integer') limit 1`);
        const name = sql.identifier(column?.name ?? "");
        if (updates) await expect(db.execute(sql`update ${sql.identifier(table)} set ${name} = ${name}`), `update ${table}`).rejects.toMatchObject({ cause: { code: "55000" } });
        if (deletes) await expect(db.execute(sql`delete from ${sql.identifier(table)}`), `delete from ${table}`).rejects.toMatchObject({ cause: { code: expect.stringMatching(/^(55000|23503|23001)$/) } });
      }
    };
    await check();
    // Neither a setting nor deleting the user directly gets around it.
    await expect(db.transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.actor_type', 'worker', true), set_config('app.actor_id', 'iuno_purger', true)`);
      await transaction.execute(sql`delete from audit_events`);
    })).rejects.toMatchObject({ cause: { code: "55000" } });
    await expect(db.execute(sql`delete from users`)).rejects.toThrow();

    // Also right after a purge on the same connection.
    const { userId } = await seedEverythingOfUser(db);
    await waitAWeek(userId);
    expect(await purgeAccount(db, (await planned(userId)).id)).toBe(true);
    await seedEverythingOfUser(db);
    await check();
  });

  describe("AccountDeletionRepository", () => {
    it("plans it for a week later, signs the user out everywhere, and stops the notifications", async () => {
      const { userId } = await seedEverythingOfUser(db);
      const other = await seedEverythingOfUser(db);
      const deletions = new AccountDeletionRepository(db, userId);
      await deletions.cancel(trace);
      expect(await deletions.find()).toBeUndefined();

      const first = await deletions.request(7, trace);
      expect(first.scheduledFor.getTime() - first.requestedAt.getTime()).toBe(7 * 86_400_000);
      expect((await db.select().from(authSessions)).map((session) => session.userId)).toEqual([other.accountId]);
      expect((await db.select().from(pushSubscriptions)).map((subscription) => subscription.userId)).toEqual([other.userId]);

      // Signed in again, and asked again: signed out again, but the day stays.
      await seedSession(db, userId);
      expect(await deletions.request(7, trace)).toEqual(first);
      expect(await db.$count(authSessions)).toBe(1);
    });

    it("can be called off until it is done, by nobody else", async () => {
      const { userId } = await seedEverythingOfUser(db);
      const other = await seedEverythingOfUser(db);
      await waitAWeek(userId);
      const { id } = await planned(userId);
      await new AccountDeletionRepository(db, other.userId).cancel(trace);
      expect(await planned(userId)).toMatchObject({ id });
      await new AccountDeletionRepository(db, userId).cancel(trace);
      expect(await purgeAccount(db, id)).toBe(false);
      expect(await read(sql`select from users where id = ${userId}`)).toHaveLength(1);
    });
  });
});
