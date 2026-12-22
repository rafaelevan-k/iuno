import { sql } from "drizzle-orm";

import type { IunoDatabase } from "./client.js";

export type UserTransactionContext = {
  /** Owner of the data that the transaction changes. */
  userId: string;
  actorType: "user" | "system" | "worker" | "provider";
  /** Correlates audit events with the request or job that caused them. */
  traceId: string;
};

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
  return db.transaction(async (transaction) => {
    // Only a user acts as themselves; other actors are identified by type.
    const actorId = context.actorType === "user" ? context.userId : "";
    await transaction.execute(sql`
      select
        set_config('app.actor_type', ${context.actorType}, true),
        set_config('app.actor_id', ${actorId}, true),
        set_config('app.trace_id', ${context.traceId}, true)
    `);
    return work(transaction);
  });
}
