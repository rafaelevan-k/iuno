import { sql } from "drizzle-orm";

import type { IunoDatabase } from "./client.js";

export type UserTransactionContext = {
  /** Owner of the data that the transaction changes. */
  userId: string;
  actorType: "user" | "system" | "worker" | "provider";
  /** Correlates audit events with the request or job that caused them. */
  traceId: string;
};

/** The trace ID of the transaction that a query is a part of; null outside of one. */
export const currentTraceId = sql<string | null>`nullif(current_setting('app.trace_id', true), '')`;

/**
 * Runs `work` in one transaction whose audit events carry the given context.
 *
 * The settings are transaction-local because the runtime connection goes
 * through a transaction pooler, where a session setting would leak into another
 * client's work. Every query must use the handle passed to `work`.
 */
export function withUserTransaction<Result>(
  db: IunoDatabase,
  context: UserTransactionContext,
  work: (transaction: IunoDatabase) => Promise<Result>,
): Promise<Result> {
  return begin(db, context, null, work);
}

/** Any text as a part of a statement, in letters and digits only. */
const literal = (text: string) => `convert_from(decode('${Buffer.from(text).toString("hex")}', 'hex'), 'UTF8')`;

function begin<Result>(db: IunoDatabase, { actorType, userId, traceId }: UserTransactionContext, lock: string | null, work: (transaction: IunoDatabase) => Promise<Result>): Promise<Result> {
  // Only a user acts as themselves; other actors are identified by type.
  const settings = { "app.actor_type": actorType, "app.actor_id": actorType === "user" ? userId : "", "app.trace_id": traceId };
  const steps = Object.entries(settings).map(([name, value]) => `set_config('${name}', ${literal(value)}, true)`);
  if (lock !== null) steps.push(`pg_advisory_xact_lock(hashtextextended(${literal(lock)}, 0))`);
  return db.transaction(async (transaction) => {
    // Without parameters it takes one round trip instead of two. It has to be
    // over before `work` begins: queries may overtake one that nobody waits for.
    await transaction.execute(sql.raw(`select ${steps.join(", ")}`));
    return work(transaction);
  });
}

/**
 * Runs a check-then-write as one atomic step. The advisory lock lets only one
 * such step per user and `scope` run at a time, so a decision based on what was
 * read is still true when it is written. It is released on commit or rollback,
 * which also suits the transaction pooler.
 */
export function withLockedUserTransaction<Result>(
  db: IunoDatabase,
  context: UserTransactionContext,
  scope: "ledger" | "financial-profile" | "risk-assessment" | "goals" | "consents" | "settings" | "onboarding" | "watchlist" | "notification-settings" | "journal" | "behavior" | "assistant" | "ai-usage" | "sync" | "data-export" | "account-deletion",
  work: (transaction: IunoDatabase) => Promise<Result>,
): Promise<Result> {
  // Not a part of the first query of `work`: that one must see what the previous
  // lock holder committed.
  return begin(db, context, `iuno:${scope}:${context.userId}`, work);
}

/** Everything that `work` reads is from one moment, whatever others change meanwhile. */
export const readAtOneMoment = <Result>(db: IunoDatabase, work: (transaction: IunoDatabase) => Promise<Result>): Promise<Result> =>
  db.transaction(work, { isolationLevel: "repeatable read", accessMode: "read only" });

/** The database's own clock, so that API processes agree on the order. */
export async function readDatabaseClock(db: IunoDatabase): Promise<Date> {
  const [row] = await db
    .select({ now: sql<string>`floor(extract(epoch from clock_timestamp()) * 1000)::bigint` })
    .from(sql`(select 1) as one`);
  return new Date(Number(row?.now));
}
