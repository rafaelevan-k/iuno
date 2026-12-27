import { sql, type SQL } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createDatabaseClient, type IunoDatabase } from "./client.js";
import { InstrumentRepository, PushSubscriptionRepository, SyncRepository } from "./repositories/index.js";
import { goals, users } from "./schema/index.js";
import { createTestDatabase, listTablesOfUsers, seedEverythingOfUser, seedUser, type TestDatabase } from "./testing/index.js";

const REFUSED = { cause: { code: "42501" } };
const trace = { traceId: "test" };

/** Before there is a user somebody has to sign in, so the API reaches these for everybody. */
const isForSigningIn = (table: string) => table.startsWith("auth_");

describe("the rights of the API and the jobs in the database", () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(() => database.reset());
  afterAll(() => database?.close());

  const read = async <Row>(db: IunoDatabase, query: SQL) => ((await db.execute(query)) as unknown as { rows: Row[] }).rows;
  const readAll = async (db: IunoDatabase, table: string) => (await read<{ row: string }>(db, sql`select to_jsonb(t)::text as row from ${sql.identifier(table)} as t order by 1`)).map(({ row }) => row);

  it("gives each table to whoever uses it, with a policy that says which rows", async () => {
    // When this fails for a new table: decide what each role may do with it, as in migration 0034 and docs/database-roles.md.
    const forgotten = await read(database.db, sql`
      select c.relname as table, role from pg_class as c, unnest(array['iuno_api', 'iuno_worker']) as role
      where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace and (
        not c.relrowsecurity
        or has_any_column_privilege(role, c.oid, 'SELECT, INSERT, UPDATE') <> exists (select from pg_policy where polrelid = c.oid and polroles = array[role::regrole::oid])
        or not has_any_column_privilege('iuno_api', c.oid, 'SELECT, INSERT, UPDATE') and not has_any_column_privilege('iuno_worker', c.oid, 'SELECT, INSERT, UPDATE')
      )
    `);
    expect(forgotten).toEqual([]);
  });

  it("lets neither get around the policies, change the schema, or act as somebody else", async () => {
    expect(await read(database.db, sql`
      select rolname as name, rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication as "isPowerful", rolcanlogin as "canLogin",
        has_schema_privilege(oid, 'public', 'CREATE') as "canCreate",
        exists (select from pg_auth_members where member = pg_roles.oid) as "canBecomeAnother",
        exists (select from pg_class where relowner = pg_roles.oid) as "ownsTables"
      from pg_roles where rolname in ('iuno_api', 'iuno_worker') order by 1
    `)).toEqual(["iuno_api", "iuno_worker"].map((name) => ({ name, isPowerful: false, canLogin: false, canCreate: false, canBecomeAnother: false, ownsTables: false })));
    expect(await read(database.db, sql`
      select c.relname, role from pg_class as c, unnest(array['iuno_api', 'iuno_worker']) as role
      where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace and has_table_privilege(role, c.oid, 'TRUNCATE, REFERENCES, TRIGGER')
    `)).toEqual([]);
  });

  it("lets neither rewrite what is history", async () => {
    const history = ["audit_events", "consents", "decision_logs", "recommendations", "recommendation_allocations", "recommendation_candidates", "recommendation_fact_links", "recommendation_snapshots", "calculated_facts", "market_snapshots"];
    expect(await read(database.db, sql`
      select name, role from unnest(${sql.raw(`array['${history.join("', '")}']`)}) as name, unnest(array['iuno_api', 'iuno_worker']) as role
      where has_any_column_privilege(role, name, 'UPDATE') or has_table_privilege(role, name, 'DELETE')
    `)).toEqual([]);
  });

  it("shows the API the rows of the signed-in user, and nobody else's", async () => {
    const mine = await seedEverythingOfUser(database.db);
    const theirs = await seedEverythingOfUser(database.db);
    const api = database.forUser(mine.userId);
    const readable = (await read<{ name: string }>(database.db, sql`select relname as name from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace and has_table_privilege('iuno_api', oid, 'SELECT')`)).map(({ name }) => name);
    const tables = (await listTablesOfUsers(database.db)).filter((table) => readable.includes(table) && !isForSigningIn(table));
    expect(tables.length).toBeGreaterThan(35);

    for (const table of tables) {
      const all = await readAll(database.db, table);
      const seen = await readAll(api, table);
      const seenByOther = await readAll(database.forUser(theirs.userId), table);
      expect(seen.length, table).toBeGreaterThan(0);
      expect(seen.length, table).toBeLessThan(all.length);
      expect(JSON.stringify(seen), table).not.toContain(theirs.userId);
      // Rows without a user are for everybody; the rest is seen by one of them.
      const shared = seen.filter((row) => seenByOther.includes(row));
      expect(shared.filter((row) => (JSON.parse(row) as { user_id?: string | null }).user_id !== null), table).toEqual([]);
    }
  });

  it("shows the API nothing of anybody before they sign in, apart from who has an account", async () => {
    const { userId } = await seedEverythingOfUser(database.db);
    for (const table of ["goals", "transactions", "journal_entries", "recommendations", "import_rows", "audit_events"]) expect(await readAll(database.api, table), table).toEqual([]);
    expect(await database.api.select({ id: users.id }).from(users)).toEqual([{ id: userId }]);
  });

  it("lets the API write for the signed-in user only", async () => {
    const mine = await seedUser(database.db);
    const theirs = await seedEverythingOfUser(database.db);
    const api = database.forUser(mine.id);
    const [goal] = await database.db.select().from(goals);
    if (goal === undefined) throw new Error("The seed has no goal");

    await expect(api.insert(goals).values({ ...goal, id: undefined, userId: theirs.userId })).rejects.toMatchObject(REFUSED);
    // What is out of reach is not there: nothing fails, and nothing changes.
    expect(await api.update(goals).set({ name: "Diubah" }).returning()).toEqual([]);
    const [own] = await api.insert(goals).values({ ...goal, id: undefined, userId: mine.id }).returning();
    await expect(api.update(goals).set({ userId: theirs.userId })).rejects.toMatchObject(REFUSED);
    expect(await database.db.select({ userId: goals.userId, name: goals.name }).from(goals)).toEqual(expect.arrayContaining([{ userId: theirs.userId, name: goal.name }, { userId: mine.id, name: own?.name }]));
    // The audit trail cannot be made to blame somebody else either.
    await expect(api.execute(sql`insert into audit_events (user_id, actor_type, entity_type, action) values (${theirs.userId}, 'user', 'goals', 'update')`)).rejects.toMatchObject(REFUSED);
  });

  it("keeps passwords, keys, and tokens from the jobs", async () => {
    await seedEverythingOfUser(database.db);
    const secrets = { auth_accounts: ["password", "access_token", "refresh_token", "id_token"], auth_sessions: ["token"], auth_passkeys: ["public_key", "credential_id"], auth_two_factors: ["secret", "backup_codes"], auth_verifications: ["identifier", "value"] };
    for (const [table, columns] of Object.entries(secrets)) {
      for (const column of columns) await expect(database.worker.execute(sql`select ${sql.identifier(column)} from ${sql.identifier(table)}`), `${table}.${column}`).rejects.toMatchObject(REFUSED);
    }
    for (const table of Object.keys(secrets)) await expect(database.worker.execute(sql`update ${sql.identifier(table)} set id = id`), table).rejects.toMatchObject(REFUSED);
    expect(await read(database.worker, sql`select provider_id from auth_accounts`)).not.toEqual([]);
  });

  it("does not let the API delete an account or do the work of the jobs", async () => {
    const { userId } = await seedEverythingOfUser(database.db);
    const api = database.forUser(userId);
    const [deletion] = await read<{ id: string }>(api, sql`select id from account_deletions`);
    for (const query of [
      sql`select public.iuno_purge_account(${deletion?.id})`,
      sql`select from job_attempts`,
      sql`insert into ai_usage_events default values`,
      sql`delete from users`,
      sql`alter table goals disable row level security`,
    ]) await expect(api.execute(query)).rejects.toThrow();
  });

  it("answers the few questions about others without showing them", async () => {
    const mine = await seedUser(database.db);
    const theirs = await seedEverythingOfUser(database.db);
    const api = database.forUser(mine.id);
    const [entry] = await read<{ id: string }>(database.db, sql`select id from transactions where user_id = ${theirs.userId}`);
    const [used] = await read<{ id: string }>(database.db, sql`select instrument_id as id from watchlist_items where user_id = ${theirs.userId}`);
    if (entry === undefined || used === undefined) throw new Error("The seed has no transaction or watched instrument");

    const sync = new SyncRepository(api, mine.id);
    expect(await sync.isIdTaken("transaction", entry.id)).toBe(true);
    expect(await sync.isIdTaken("journal_entry", entry.id)).toBe(false);
    expect(await sync.everHad("transaction", entry.id)).toBe(false);
    expect(await new InstrumentRepository(api, mine.id).isUsedByOthers(used.id)).toBe(true);
    expect(await new InstrumentRepository(database.forUser(theirs.userId), theirs.userId).isUsedByOthers(used.id)).toBe(false);

    const [browser] = await new PushSubscriptionRepository(database.forUser(theirs.userId), theirs.userId).list();
    if (browser === undefined) throw new Error("The seed has no push subscription");
    const { endpoint, p256dh, auth } = browser;
    await new PushSubscriptionRepository(api, mine.id).save({ endpoint, p256dh, auth }, trace);
    expect(await read(database.db, sql`select user_id as "userId" from push_subscriptions where endpoint = ${endpoint}`)).toEqual([{ userId: mine.id }]);
  });

  it("refuses a user ID that is not one, before it reaches the database", () => {
    const client = createDatabaseClient({ connectionString: "postgresql://nobody@localhost:1/none" });
    for (const id of ["", "' or true --", "0'; set role iuno_owner; --"]) expect(() => client.forUser(id)).toThrow("A user ID must be a UUID");
  });
});
