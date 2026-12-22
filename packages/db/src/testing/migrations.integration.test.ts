import { readdirSync } from "node:fs";

import { sql } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { coreTables } from "../schema/core.js";
import {
  createTestDatabase,
  migrationsFolder,
  type TestDatabase,
} from "./index.js";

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
      coreTables.map((table) => getTableConfig(table).name).sort(),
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
