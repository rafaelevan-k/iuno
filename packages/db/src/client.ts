import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres, { type Sql, type TransactionSql } from "postgres";

import { checkDatabaseUrl, readDatabaseUrl } from "./env.js";

export type DatabaseClientOptions = {
  connectionString?: string | undefined;
  maxConnections?: number;
};

/** Letters and digits only, so it can stand in a statement that takes no parameters. */
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Tells the policies of the database whose rows the rest of the transaction may reach. */
export function actForUser(userId: string): string {
  if (!UUID.test(userId)) throw new Error("A user ID must be a UUID");
  return `set local app.user_id = '${userId}'`;
}

/** The same connections, on which every query runs in a transaction that begins with `setting`. */
function beginWith(client: Sql, setting: string): Sql {
  const begin = <Result>(work: (transaction: TransactionSql) => Result | Promise<Result>) => client.begin((transaction) => {
    // Nobody waits for it: it travels with the next query, and when it fails so does the transaction.
    void transaction.unsafe(setting).execute();
    return work(transaction);
  });
  const unsafe: Sql["unsafe"] = ((...query: Parameters<Sql["unsafe"]>) => ({
    then: (...handlers: Parameters<Promise<unknown>["then"]>) => begin((transaction) => transaction.unsafe(...query)).then(...handlers),
    values: () => begin((transaction) => transaction.unsafe(...query).values()),
  })) as unknown as Sql["unsafe"];
  // All that Drizzle needs of a client.
  return { options: client.options, begin, unsafe } as unknown as Sql;
}

export function createDatabaseClient(options: DatabaseClientOptions = {}) {
  const queryClient = postgres(
    options.connectionString === undefined ? readDatabaseUrl("DATABASE_URL") : checkDatabaseUrl(options.connectionString, "The database address"),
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
    /** For what comes before anybody is signed in. */
    db: drizzle({ client: queryClient }),
    /** For one user. With the role of the API, the database itself keeps everybody else's rows out of reach. */
    forUser: (userId: string): IunoDatabase => drizzle({ client: beginWith(queryClient, actForUser(userId)) }),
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
