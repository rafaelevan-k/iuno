import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

import type { IunoDatabase } from "../client.js";

export const migrationsFolder = fileURLToPath(
  new URL("../../migrations", import.meta.url),
);

/**
 * Objects a Supabase project provides before the first migration runs. The
 * default privileges mirror Supabase, so a migration that forgets to revoke
 * browser-role access leaves a table exposed here as well.
 */
export const SUPABASE_PREREQUISITES = `
  CREATE SCHEMA IF NOT EXISTS extensions;
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE ROLE service_role NOLOGIN BYPASSRLS;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT ALL ON TABLES TO anon, authenticated, service_role;
`;

export type TestDatabase = {
  db: IunoDatabase;
  /** Empties every application table, but keeps the migrated schema and the policies that came with it. */
  reset: () => Promise<void>;
  /** Applies the migrations that have not run yet. */
  migrate: () => Promise<void>;
  close: () => Promise<void>;
};

/**
 * Starts an in-process PostgreSQL and applies every migration from scratch.
 * Create one per test file and call `reset` between tests. Pass another folder
 * to start from an older schema and then upgrade it with `migrate`.
 */
export async function createTestDatabase(
  initialMigrationsFolder = migrationsFolder,
): Promise<TestDatabase> {
  const client = await PGlite.create({ extensions: { pgcrypto } });

  try {
    await client.exec(SUPABASE_PREREQUISITES);
    const db = drizzle({ client });
    await migrate(db, { migrationsFolder: initialMigrationsFolder });

    return {
      db,
      reset: async () => {
        const tables = await db.execute<{ name: string }>(sql`
          select format('%I.%I', schemaname, tablename) as name
          from pg_tables where schemaname = 'public' and tablename <> 'recommendation_policy_versions'
        `);
        const names = tables.rows.map(({ name }) => name).join(", ");
        // TRUNCATE does not fire the row-level immutability triggers.
        if (names !== "") await client.exec(`TRUNCATE ${names} CASCADE`);
      },
      migrate: () => migrate(db, { migrationsFolder }),
      close: () => client.close(),
    };
  } catch (error) {
    await client.close();
    throw error;
  }
}
