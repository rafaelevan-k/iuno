import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { migrationsFolder } from "../migrations-folder.js";
import { corporateActions, dataFetches, indicatorValues } from "../schema/core.js";
import { seedEverythingOfUser, seedInstrument, seedUser } from "../testing/index.js";
import { createTestDatabaseServer, type TestDatabase, type TestDatabaseServer } from "../testing/server.js";
import { createBackup } from "./backup.js";
import { restoreBackup } from "./restore.js";

const folder = mkdtempSync(join(tmpdir(), "iuno-backup-"));
const key = randomBytes(32);
const file = join(folder, "whole.backup");
const NASTY = "tab\t line\nbreak \\N \\. \\\\ \r \"quote\" 'one' é 漢字 🌙 ";

/** Everything about the schema that a restore takes away for a while, or that the migrations made. */
const SCHEMA = sql.raw(`
  select 'constraint' as kind, conrelid::regclass::text || ' ' || conname as name, pg_get_constraintdef(oid) as definition from pg_constraint where connamespace = 'public'::regnamespace
  union all select 'trigger', tgrelid::regclass::text || ' ' || tgname, tgenabled::text || pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
  union all select 'policy', tablename || ' ' || policyname, concat_ws(' ', cmd, roles::text, qual, with_check) from pg_policies
  union all select 'table', relname, concat_ws(' ', relrowsecurity, array_to_string(array(select unnest(relacl)::text order by 1), ' ')) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
  union all select 'index', indexname, indexdef from pg_indexes where schemaname = 'public'
  order by 1, 2
`);

describe("a backup", () => {
  let source: TestDatabaseServer;
  let target: TestDatabaseServer;
  const addressOf = (database: TestDatabase) => database.connectionStringOf("iuno_owner");
  const backUp = (name: string) => createBackup({ connectionString: addressOf(source), key, file: join(folder, name) });
  const restore = (from = file, to: TestDatabase = target, withKey = key) => restoreBackup({ connectionString: addressOf(to), key: withKey, file: from });
  const ask = async (database: TestDatabase, query: ReturnType<typeof sql>) => [...await database.connect("iuno_owner").db.execute(query)];
  const tablesOf = (database: TestDatabase) => ask(database, sql`select tablename from pg_tables where schemaname in ('public', 'drizzle')`);

  beforeAll(async () => {
    [source, target] = await Promise.all([createTestDatabaseServer(), createTestDatabaseServer({ empty: true })]);
    const { db } = source.connect("iuno_owner");
    await seedEverythingOfUser(db);
    await db.execute(sql`update auth_users set name = ${NASTY}`);
    // Refers to an instrument that comes later in the same table.
    const [first, second] = [await seedInstrument(db), await seedInstrument(db)];
    await db.execute(sql`update instruments set merged_into_id = ${second.id} where id = ${first.id}`);
    // Shared by everybody, so not among what a user has.
    await db.insert(corporateActions).values({ instrumentId: second.id, type: "stock_split", effectiveDate: "2026-01-02", unitsBefore: "1", unitsAfter: "2", fractionRule: "down", source: "test" });
    await db.insert(dataFetches).values({ provider: "test", outcome: "stored", rawPayload: { text: NASTY } });
    await db.execute(sql`insert into data_fetches (provider, outcome, raw_payload) select 'large', 'stored', to_jsonb(repeat(md5(n::text), 2000 + n)) from generate_series(1, 60) as n`);
    await db.insert(indicatorValues).values({ indicator: "bi_rate", asOf: "2026-01-02", value: "4.7500", source: "test" });
    await backUp("whole.backup");
  }, 120_000);
  afterAll(async () => {
    await Promise.all([source?.close(), target?.close()]);
    rmSync(folder, { recursive: true, force: true });
  });

  it("cannot be read without its key, and is only for the one who made it", () => {
    const content = readFileSync(file).toString("latin1");
    expect(content.startsWith("IUNO-BACKUP-1\n")).toBe(true);
    expect(content).not.toMatch(/users|"table|Rumah/);
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("is refused when it was damaged, cut off, or made with another key, before the database is touched", async () => {
    const content = readFileSync(file);
    const damaged = Buffer.from(content);
    damaged[content.length >> 1]! ^= 1;
    const files = { damaged, cut: content.subarray(0, -100), other: Buffer.from("something else entirely, but long enough to look at it, which takes 62 bytes") };
    for (const [name, bytes] of Object.entries(files)) writeFileSync(join(folder, name), bytes);
    await expect(restore(join(folder, "damaged"))).rejects.toMatchObject({ code: "damaged_or_other_key" });
    await expect(restore(join(folder, "cut"))).rejects.toMatchObject({ code: "damaged_or_other_key" });
    await expect(restore(join(folder, "other"))).rejects.toMatchObject({ code: "not_a_backup" });
    await expect(restore(file, target, randomBytes(32))).rejects.toMatchObject({ code: "damaged_or_other_key" });
    expect(await tablesOf(target)).toEqual([]);
  });

  it("comes back as it was: every row, and every rule about the rows", async () => {
    const before = await backUp("before.backup");
    expect(Object.keys(before.contents)).toHaveLength((await ask(source, sql`select 1 from pg_tables where schemaname = 'public'`)).length);
    expect(Object.entries(before.contents).filter(([, { rows }]) => rows === 0).map(([table]) => table)).toEqual([]);

    const restored = await restore();
    expect(restored.contents).toEqual(before.contents);
    // Asked in another way than the restore itself compares.
    for (const table of Object.keys(before.contents)) {
      const rows = sql`select md5(string_agg(one, '|' order by one collate "C")) as hash from (select t::text as one from ${sql.identifier(table)} as t) as rows`;
      expect(await ask(target, rows), table).toEqual(await ask(source, rows));
    }
    expect(await ask(target, sql`select name from auth_users`)).toEqual([{ name: NASTY }]);
    expect(await ask(target, SCHEMA)).toEqual(await ask(source, SCHEMA));
    expect(await ask(target, sql`select hash, created_at from drizzle.__drizzle_migrations order by id`)).toEqual(await ask(source, sql`select hash, created_at from drizzle.__drizzle_migrations order by id`));
  }, 60_000);

  it("never overwrites a database that is in use", async () => {
    await expect(restore()).rejects.toMatchObject({ code: "not_empty" });
    await expect(restore(file, source)).rejects.toMatchObject({ code: "not_empty" });
  });

  it("takes what was there at one moment, while others go on writing", async () => {
    const { db } = source.connect("iuno_owner");
    let working = true;
    const others = (async () => { while (working) await seedUser(db); })();
    const { contents } = await backUp("busy.backup");
    working = false;
    await others;
    // Each new user leaves an audit event in the same transaction.
    const [counts] = await ask(source, sql`select (select count(*)::int from users) as users, (select count(*)::int from audit_events) as events`) as [{ users: number; events: number }];
    expect(contents.audit_events!.rows - contents.users!.rows).toBe(counts.events - counts.users);
  });

  it("does not stop at a table that fills the connection to its end", async () => {
    for (let time = 0; time < 20; time += 1) await backUp("large.backup");
  }, 60_000);

  it("leaves nothing half done", async () => {
    const [other, last] = await Promise.all([createTestDatabaseServer({ empty: true }), createTestDatabaseServer({ empty: true })]);
    const backUpOther = async (name: string) => {
      await createBackup({ connectionString: addressOf(other), key, file: join(folder, name) });
      return join(folder, name);
    };
    try {
      await expect(backUpOther("none.backup")).rejects.toMatchObject({ code: "not_migrated" });
      expect(readdirSync(folder).filter((name) => name.startsWith("none"))).toEqual([]);

      await restore(file, other);
      // A version that this code does not know.
      await ask(other, sql`update drizzle.__drizzle_migrations set created_at = created_at + 1`);
      const newer = await backUpOther("newer.backup");
      await expect(restore(newer, last)).rejects.toMatchObject({ code: "unknown_version" });
      expect(await tablesOf(last)).toEqual([]);
      await ask(other, sql`update drizzle.__drizzle_migrations set created_at = created_at - 1`);

      // A row that refers to nothing is only noticed after everything was filled in.
      await ask(other, sql`alter table goals drop constraint goals_user_id_users_id_fk, disable trigger user`);
      await ask(other, sql`update goals set user_id = gen_random_uuid()`);
      const broken = await backUpOther("broken.backup");
      await expect(restore(broken, last)).rejects.toMatchObject({ code: "23503" });
      expect(await tablesOf(last)).toEqual([]);
    } finally {
      await Promise.all([other.close(), last.close()]);
    }
  }, 120_000);

  it("of an older version comes back at that version, and can be migrated from there", async () => {
    const fresh = await createTestDatabaseServer({ empty: true });
    try {
      // As it was before the last migration, which only gives rights.
      await ask(target, sql`delete from drizzle.__drizzle_migrations where id = (select max(id) from drizzle.__drizzle_migrations)`);
      const older = join(folder, "older.backup");
      await createBackup({ connectionString: addressOf(target), key, file: older });
      await restore(older, fresh);
      expect(await ask(fresh, sql`select 1 from pg_policies where policyname = 'iuno_worker_all'`)).toEqual([]);
      await migrate(fresh.connect("iuno_owner").db, { migrationsFolder });
      expect(await ask(fresh, SCHEMA)).toEqual(await ask(source, SCHEMA));
      expect(await ask(fresh, sql`select name from auth_users`)).toEqual(await ask(source, sql`select name from auth_users`));
    } finally {
      await fresh.close();
    }
  }, 60_000);
});
