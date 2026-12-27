import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { readDatabaseUrl } from "./env.js";

export type DatabaseClientOptions = {
  connectionString?: string;
  maxConnections?: number;
};

export function createDatabaseClient(options: DatabaseClientOptions = {}) {
  const queryClient = postgres(
    options.connectionString ?? readDatabaseUrl("DATABASE_URL"),
    {
      max: options.maxConnections ?? 1,
      prepare: false,
      connect_timeout: 10,
      idle_timeout: 20,
      // Printed otherwise, although a notice can quote a row.
      onnotice: () => undefined,
    },
  );

  return {
    db: drizzle({ client: queryClient }),
    // Without a limit this waits forever for a database that stopped answering.
    close: () => queryClient.end({ timeout: 5 }),
  };
}

/** Rejects when the database cannot answer a trivial query. */
export async function pingDatabase(db: IunoDatabase): Promise<void> {
  await db.execute(sql`select 1`);
}

export type DatabaseClient = ReturnType<typeof createDatabaseClient>;
/** Driver-neutral, so repositories also run on the in-process test database. */
export type IunoDatabase = PgDatabase<PgQueryResultHKT, Record<string, never>>;
