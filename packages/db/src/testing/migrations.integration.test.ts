import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { authTables } from "../schema/auth.js";
import { coreTables } from "../schema/core.js";
import {
  createTestDatabase,
  migrationsFolder,
  seedTransaction,
  type TestDatabase,
} from "./index.js";

/** Copies the migrations before `tag`, as an already deployed database has. */
function migrationsBefore(tag: string): string {
  const journal = JSON.parse(
    readFileSync(join(migrationsFolder, "meta/_journal.json"), "utf8"),
  ) as { entries: { tag: string }[] };
  const end = journal.entries.findIndex((entry) => entry.tag === tag);
  if (end < 0) throw new Error(`Unknown migration: ${tag}`);

  const folder = mkdtempSync(join(tmpdir(), "iuno-migrations-"));
  const entries = journal.entries.slice(0, end);
  mkdirSync(join(folder, "meta"));
  writeFileSync(join(folder, "meta/_journal.json"), JSON.stringify({ ...journal, entries }));
  for (const entry of entries) {
    copyFileSync(join(migrationsFolder, `${entry.tag}.sql`), join(folder, `${entry.tag}.sql`));
  }
  return folder;
}

describe("migrations on a fresh PostgreSQL", () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  afterAll(async () => {
    await database?.close();
  });

  async function rows<Row extends Record<string, unknown>>(
    query: ReturnType<typeof sql>,
  ): Promise<Row[]> {
    return ((await database.db.execute(query)) as unknown as { rows: Row[] }).rows;
  }

  it("runs on the same PostgreSQL major version as Supabase", async () => {
    const [version] = await rows<{ major: number }>(
      sql`select current_setting('server_version_num')::int / 10000 as major`,
    );
    expect(version?.major).toBe(17);
  });

  it("applies every SQL file in the migrations folder", async () => {
    const files = readdirSync(migrationsFolder).filter((file) => file.endsWith(".sql"));
    const [applied] = await rows<{ count: number }>(
      sql`select count(*)::int as count from drizzle.__drizzle_migrations`,
    );
    expect(applied?.count).toBe(files.length);
  });

  it("creates every table declared in the schema", async () => {
    const tables = await rows<{ name: string }>(
      sql`select tablename as name from pg_tables where schemaname = 'public'`,
    );
    expect(tables.map(({ name }) => name).sort()).toEqual(
      [...authTables, ...coreTables].map((table) => getTableConfig(table).name).sort(),
    );
  });

  it("enables RLS and denies browser roles on every table", async () => {
    const exposed = await rows(sql`
      select c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and (
          not c.relrowsecurity
          or has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
          or has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
        )
    `);
    expect(exposed).toEqual([]);
  });
});

describe("upgrading a database that already has transactions", () => {
  it("keeps recorded values while adding NAV decimals and versions", async () => {
    const folder = migrationsBefore("0002_unit_price_precision");
    let database: TestDatabase | undefined;
    try {
      database = await createTestDatabase(folder);
      const { db } = database;
      // Raw SQL, because the table definitions describe the newest schema.
      const user = { id: "00000000-0000-4000-8000-000000000001" };
      await db.execute(sql`insert into users (id, identity_provider, identity_subject) values (${user.id}, 'iuno-local', 'local-owner')`);
      const instrument = { id: "00000000-0000-4000-8000-000000000002" };
      await db.execute(sql`
        insert into instruments (id, external_id, asset_class, name, issuer_or_manager, minimum_order, lot_size, fee_schedule, liquidity_terms)
        values (${instrument.id}, 'manual:old', 'money_market_fund', 'Reksa Dana Lama', 'Manajer', 0, 1, '{}', '{}')
      `);
      const entry = {
        type: "subscription",
        instrumentId: instrument.id,
        quantity: "1.5",
        unitPrice: "1523.46",
        grossAmount: "2285.19",
        cashAmount: "-2285.19",
      };
      const read = async () => (await db.execute(sql`select * from transactions`)) as unknown as { rows: object[] };
      await db.execute(sql`
        insert into transactions (user_id, instrument_id, type, quantity, unit_price, gross_amount, cash_amount, occurred_at, idempotency_key, metadata)
        values (${user.id}, ${instrument.id}, 'subscription', 1.5, 1523.46, 2285.19, -2285.19, now(), 'old', '{}')
      `);
      const [before] = (await read()).rows;
      expect(before).toMatchObject({ unit_price: "1523.46" });

      await database.migrate();

      expect((await read()).rows).toEqual([
        { ...before, unit_price: "1523.46000000", version: 1, import_batch_id: null, recommendation_id: null },
      ]);
      const [oldInstrument] = ((await db.execute(sql`select * from instruments`)) as unknown as { rows: object[] }).rows;
      expect(oldInstrument).toMatchObject({ minimum_order: "0.00", metadata_status: "unverified", metadata_verified_on: null, merged_into_id: null, version: 1 });
      const precise = await seedTransaction(db, user.id, { ...entry, unitPrice: "1523.45670001" });
      expect(precise.unitPrice).toBe("1523.45670001");
    } finally {
      await database?.close();
      rmSync(folder, { recursive: true, force: true });
    }
  }, 30_000);

  it("lists what was there before for devices that synchronise", async () => {
    const folder = migrationsBefore("0029_offline_sync");
    let database: TestDatabase | undefined;
    try {
      database = await createTestDatabase(folder);
      const { db } = database;
      const users = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];
      for (const id of users) {
        await db.execute(sql`insert into users (id, identity_provider, identity_subject) values (${id}, 'iuno', ${id})`);
        await db.execute(sql`
          insert into transactions (user_id, type, gross_amount, cash_amount, occurred_at, idempotency_key, metadata, updated_at)
          values (${id}, 'cash_deposit', 1000, 1000, now(), 'second', '{}', '2026-08-02'), (${id}, 'cash_deposit', 1000, 1000, now(), 'first', '{}', '2026-08-01')
        `);
        const sealed = `${"a".repeat(16)}.${"b".repeat(64)}`;
        await db.execute(sql`insert into journal_entries (user_id, thesis, key_version, updated_at) values (${id}, ${sealed}, 1, '2026-08-03')`);
      }

      await database.migrate();

      const { rows } = (await db.execute(sql`
        select sync_changes.user_id, change_number::integer, sync_changes.entity_type, idempotency_key
        from sync_changes left join transactions on transactions.id = entity_id
        order by sync_changes.user_id, change_number
      `)) as unknown as { rows: object[] };
      expect(rows).toEqual(users.flatMap((user_id) => [
        { user_id, change_number: 1, entity_type: "transaction", idempotency_key: "first" },
        { user_id, change_number: 2, entity_type: "transaction", idempotency_key: "second" },
        { user_id, change_number: 3, entity_type: "journal_entry", idempotency_key: null },
      ]));
    } finally {
      await database?.close();
      rmSync(folder, { recursive: true, force: true });
    }
  }, 30_000);
});
