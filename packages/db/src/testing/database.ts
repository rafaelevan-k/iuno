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
 * The user that owns the database. Like `postgres` of a Supabase project it is no
 * superuser, so a migration or query that would be refused there fails here too.
 */
export const DATABASE_OWNER = "iuno_owner";

/**
 * Objects a Supabase project provides before the first migration runs. The
 * default privileges mirror Supabase, so a migration that forgets to revoke
 * browser-role access leaves a table exposed here as well.
 */
export const supabasePrerequisites = (databaseName: string) => `
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE ROLE service_role NOLOGIN BYPASSRLS;
  CREATE ROLE ${DATABASE_OWNER} LOGIN PASSWORD 'test' CREATEROLE CREATEDB BYPASSRLS;
  GRANT anon, authenticated, service_role TO ${DATABASE_OWNER};
  ALTER DATABASE ${databaseName} OWNER TO ${DATABASE_OWNER};
  CREATE SCHEMA IF NOT EXISTS extensions AUTHORIZATION ${DATABASE_OWNER};
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES FOR ROLE ${DATABASE_OWNER} IN SCHEMA public
    GRANT ALL ON TABLES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES FOR ROLE ${DATABASE_OWNER} IN SCHEMA public
    GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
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
    const { rows } = await client.query<{ name: string }>("select current_database() as name");
    await client.exec(supabasePrerequisites(rows[0]?.name ?? ""));
    await client.exec(`SET SESSION AUTHORIZATION ${DATABASE_OWNER}`);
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
