import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { behaviorSignals, type StoredEvidence } from "../schema/core.js";
import { withLockedUserTransaction } from "../transaction.js";

export type BehaviorSignalRow = typeof behaviorSignals.$inferSelect;
export type BehaviorSignalStatus = "active" | "confirmed" | "corrected" | "dismissed";
/** What detection found, or found again. */
export type BehaviorSignalFinding = Pick<BehaviorSignalRow, "evidenceReferences" | "considered" | "confidence" | "formulaVersion">;
/** What the user said about a signal, with what is left of it after that. */
export type BehaviorSignalAnswer = Pick<BehaviorSignalRow, "correction"> & { status: BehaviorSignalStatus }
  & Partial<Pick<BehaviorSignalRow, "evidenceReferences" | "leftOutEvidence" | "considered" | "confidence" | "endedAt">>;

export type BehaviorSignalPosition = { detectedAt: Date; id: string };
export type BehaviorSignalListOptions = {
  /** Only what counts at present. */
  isOpen?: true | undefined;
  types?: string[] | undefined;
  after?: BehaviorSignalPosition | undefined;
  limit: number;
};

const isOpen = and(isNull(behaviorSignals.endedAt), isNull(behaviorSignals.deletedAt), ne(behaviorSignals.status, "dismissed"));

/** Removes for good what was deleted longer ago than any evidence in it can still count. */
export async function purgeDeletedBehaviorSignals(db: IunoDatabase, days: number): Promise<number> {
  const purged = await db.delete(behaviorSignals)
    .where(and(isNotNull(behaviorSignals.deletedAt), lt(behaviorSignals.deletedAt, sql`now() - make_interval(days => ${days}::integer)`)))
    .returning({ id: behaviorSignals.id });
  return purged.length;
}

/** Patterns that were found in what one user did. */
export class BehaviorSignalRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Runs a check-then-write while nothing else changes these signals. */
  withBehaviorTransaction<Result>(
    context: { traceId: string; actorType?: "user" | "system" },
    work: (signals: BehaviorSignalRepository, transaction: IunoDatabase) => Promise<Result>,
  ): Promise<Result> {
    return withLockedUserTransaction(this.db, { userId: this.ownerUserId, actorType: "user", ...context }, "behavior", (transaction) => work(new BehaviorSignalRepository(transaction, this.ownerUserId), transaction));
  }

  /** The signals that count at present, at most one of each type. */
  async listOpen(): Promise<BehaviorSignalRow[]> {
    return this.db.select().from(behaviorSignals).where(and(eq(behaviorSignals.userId, this.ownerUserId), isOpen)).orderBy(asc(behaviorSignals.signalType));
  }

  /** The newest first, without the deleted ones. */
  async list({ isOpen: onlyOpen, types, after, limit }: BehaviorSignalListOptions): Promise<BehaviorSignalRow[]> {
    return this.db.select().from(behaviorSignals)
      .where(and(
        eq(behaviorSignals.userId, this.ownerUserId),
        isNull(behaviorSignals.deletedAt),
        onlyOpen && isOpen,
        types && inArray(behaviorSignals.signalType, types),
        after && sql`(${behaviorSignals.detectedAt}, ${behaviorSignals.id}) < (${after.detectedAt.toISOString()}::timestamptz, ${after.id}::uuid)`,
      ))
      .orderBy(desc(behaviorSignals.detectedAt), desc(behaviorSignals.id))
      .limit(limit);
  }

  async get(id: string): Promise<BehaviorSignalRow | undefined> {
    const [row] = await this.db.select().from(behaviorSignals).where(and(this.isOwn(id), isNull(behaviorSignals.deletedAt)));
    return row;
  }

  /** The evidence that the user said does not count, by type of signal. */
  async listLeftOutKeys(): Promise<Map<string, Set<string>>> {
    const rows = await this.db.select({
      type: behaviorSignals.signalType, evidence: behaviorSignals.evidenceReferences, leftOut: behaviorSignals.leftOutEvidence, status: behaviorSignals.status, deletedAt: behaviorSignals.deletedAt,
    }).from(behaviorSignals).where(eq(behaviorSignals.userId, this.ownerUserId));
    const keys = new Map<string, Set<string>>();
    for (const { type, evidence, leftOut, status, deletedAt } of rows) {
      const isRejected = status === "dismissed" || deletedAt !== null;
      keys.set(type, new Set([...(keys.get(type) ?? []), ...[...leftOut, ...(isRejected ? evidence : [])].map(({ key }) => key)]));
    }
    return keys;
  }

  async open(type: string, finding: BehaviorSignalFinding): Promise<BehaviorSignalRow> {
    // Whole milliseconds, which is what a cursor can hold.
    const now = sql`date_trunc('milliseconds', now())`;
    const [opened] = await this.db.insert(behaviorSignals).values({ ...finding, signalType: type, userId: this.ownerUserId, detectedAt: now, updatedAt: now }).returning();
    if (opened === undefined) throw new Error("The signal was not returned");
    return opened;
  }

  /** `isNews` tells whether there is something in it that the user has not seen. */
  async refresh(id: string, finding: BehaviorSignalFinding, { isNews }: { isNews: boolean }): Promise<void> {
    await this.db.update(behaviorSignals).set({ ...finding, ...(isNews ? { version: sql`${behaviorSignals.version} + 1` } : {}) }).where(this.isOwn(id));
  }

  /** There is not enough evidence any more, or it was switched off. */
  async end(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.db.update(behaviorSignals).set({ endedAt: sql`now()`, version: sql`${behaviorSignals.version} + 1` }).where(and(inArray(behaviorSignals.id, ids), eq(behaviorSignals.userId, this.ownerUserId)));
  }

  async answer(id: string, answer: BehaviorSignalAnswer): Promise<BehaviorSignalRow> {
    return this.change(id, { ...answer, correctedAt: sql`now()` });
  }

  /** Keeps nothing but which evidence must not count again. */
  async delete({ id, evidenceReferences, leftOutEvidence }: BehaviorSignalRow): Promise<void> {
    const onlyKeys = (evidence: StoredEvidence[]) => evidence.map(({ key }) => ({ key }));
    await this.change(id, { evidenceReferences: onlyKeys(evidenceReferences), leftOutEvidence: onlyKeys(leftOutEvidence), correction: null, deletedAt: sql`now()` });
  }

  private async change(id: string, change: Parameters<ReturnType<IunoDatabase["update"]>["set"]>[0]): Promise<BehaviorSignalRow> {
    const [changed] = await this.db.update(behaviorSignals).set({ ...change, version: sql`${behaviorSignals.version} + 1` }).where(this.isOwn(id)).returning();
    if (changed === undefined) throw new Error("The signal was not returned");
    return changed;
  }

  private isOwn(id: string) {
    return and(eq(behaviorSignals.id, id), eq(behaviorSignals.userId, this.ownerUserId));
  }
}
