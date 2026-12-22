import { desc, eq, max } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { consents } from "../schema/core.js";
import { withLockedUserTransaction } from "../transaction.js";

export type ConsentRow = typeof consents.$inferSelect;

export type ConsentEntry = Pick<ConsentRow, "type" | "provider" | "granted" | "documentVersion">;

/** A log of what one user agreed to and withdrew. Nothing in it changes. */
export class ConsentRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Runs a check-then-append while no other append for this user can run. */
  withAppendTransaction<Result>(
    context: { traceId: string },
    work: (consents: ConsentRepository) => Promise<Result>,
  ): Promise<Result> {
    return withLockedUserTransaction(
      this.db,
      { userId: this.ownerUserId, actorType: "user", traceId: context.traceId },
      "consents",
      (transaction) => work(new ConsentRepository(transaction, this.ownerUserId)),
    );
  }

  /** The latest entry of every type and provider: what applies now. */
  async listLatest(): Promise<ConsentRow[]> {
    return this.db
      .selectDistinctOn([consents.type, consents.provider])
      .from(consents)
      .where(eq(consents.userId, this.ownerUserId))
      .orderBy(consents.type, consents.provider, desc(consents.version));
  }

  /** Call inside `withAppendTransaction`. */
  async append(entries: ConsentEntry[]): Promise<void> {
    if (entries.length === 0) return;
    const [latest] = await this.db
      .select({ version: max(consents.version) })
      .from(consents)
      .where(eq(consents.userId, this.ownerUserId));
    const next = (latest?.version ?? 0) + 1;
    await this.db.insert(consents).values(entries.map((entry, index) => ({
      ...entry,
      userId: this.ownerUserId,
      version: next + index,
    })));
  }
}
