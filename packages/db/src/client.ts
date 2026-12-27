import { Socket } from "node:net";

import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres, { type Sql, type TransactionSql } from "postgres";

import { checkDatabaseUrl, readDatabaseUrl } from "./env.js";

export type DatabaseClientOptions = {
  connectionString?: string | undefined;
  maxConnections?: number;
  /** After this long the database gives up on a query for a user. */
  statementTimeoutMs?: number;
  /** After this long without a word, the connection is closed and whatever waited for it fails. */
  silenceMs?: number;
};

/** For the client behind the web. A page asks for several things at once, and waits 15 seconds for an answer. */
export const WHILE_SOMEBODY_WAITS = { maxConnections: 4, statementTimeoutMs: 10_000, silenceMs: 12_000 } as const satisfies DatabaseClientOptions;
/** No single query of a job or a script comes close to this. */
export const LONGEST_SILENCE_MS = 300_000;

/**
 * The driver itself waits forever for a database that went silent, and so does
 * every query behind that one. An unused connection closes in the same way.
 */
export const openSocket = (silenceMs: number) => ({ host: [host], port: [port] }: { host: string[]; port: number[] }) => {
  const socket = new Socket();
  socket.setTimeout(silenceMs, () => socket.destroy());
  // The driver checks the certificate for this name.
  return Object.assign(socket.connect(port!, host!), { host });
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
  const silenceMs = options.silenceMs ?? LONGEST_SILENCE_MS;
  const queryClient = postgres(
    options.connectionString === undefined ? readDatabaseUrl("DATABASE_URL") : checkDatabaseUrl(options.connectionString, "The database address"),
    {
      max: options.maxConnections ?? 1,
      prepare: false,
      // Has to come before the silence, after which the driver would try to connect forever.
      connect_timeout: Math.min(10, silenceMs / 2_000),
      idle_timeout: 20,
      // Its types leave this one out.
      ...{ socket: openSocket(silenceMs) },
      // Printed otherwise, although a notice can quote a row.
      onnotice: () => undefined,
    },
  );

  const limit = options.statementTimeoutMs === undefined ? "" : `; set local statement_timeout = ${Math.round(options.statementTimeoutMs)}`;
  return {
    /** For what comes before anybody is signed in. */
    db: drizzle({ client: queryClient }),
    /** For one user. With the role of the API, the database itself keeps everybody else's rows out of reach. */
    forUser: (userId: string): IunoDatabase => drizzle({ client: beginWith(queryClient, `${actForUser(userId)}${limit}`) }),
    // Without a limit this waits forever for a database that stopped answering.
    close: () => queryClient.end({ timeout: 5 }),
  };
}

/** Rejects when the database cannot answer a trivial query. */
export async function pingDatabase(db: IunoDatabase): Promise<void> {
  await db.execute(sql`select 1`);
}

/** Of the driver, of the network, and of PostgreSQL: it was not reached, was cut off, is full, or took too long. */
const UNAVAILABLE = /^(?:CONNECT_TIMEOUT|CONNECTION_(?:CLOSED|DESTROYED|ENDED)|ECONNREFUSED|ECONNRESET|EPIPE|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EAI_AGAIN|08...|53...|57014|57P0[1-5])$/;

/** Whether the same question can work a little later, because the database could not answer it now. */
export function isDatabaseUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return ("code" in error && typeof error.code === "string" && UNAVAILABLE.test(error.code)) || isDatabaseUnavailable(error.cause);
}

export type DatabaseClient = ReturnType<typeof createDatabaseClient>;
/** Driver-neutral, so repositories also run on the in-process test database. */
export type IunoDatabase = PgDatabase<PgQueryResultHKT, Record<string, never>>;
