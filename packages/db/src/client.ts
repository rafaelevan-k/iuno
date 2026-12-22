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
    },
  );

  return {
    db: drizzle({ client: queryClient }),
    close: () => queryClient.end(),
  };
}

export type DatabaseClient = ReturnType<typeof createDatabaseClient>;
/** Driver-neutral, so repositories also run on the in-process test database. */
export type IunoDatabase = PgDatabase<PgQueryResultHKT, Record<string, never>>;
