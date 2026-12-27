import { and, asc, desc, eq, inArray, isNull, lt, max, or, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { jobAttempts, jobs } from "../schema/core.js";
import { currentTraceId } from "../transaction.js";

export type NewJob = {
  type: string;
  payload: Record<string, unknown>;
  maxAttempts: number;
  /** The same work is accepted once per key. */
  dedupeKey?: string;
  userId?: string;
  delayMs?: number;
  /** Of the request that asks for it. Without it the one of the transaction counts, if there is one. */
  traceId?: string | undefined;
};

export type ClaimedJob = { id: string; type: string; payload: Record<string, unknown>; userId: string | null; attempt: number; maxAttempts: number; traceId: string; /** Since it could have started. */ waitedMs: number };

export type LostJob = Omit<ClaimedJob, "attempt" | "maxAttempts" | "waitedMs">;

/** The worker stopped without saying how it ended, such as after a restart. */
export const WORKER_LOST = "WORKER_LOST";

/** Work that nobody asked for is the start of its own trace. */
const traceId = sql<string>`coalesce(${jobs.traceId}, ${jobs.id}::text)`;
const inMs = (ms: number) => sql`now() + ${ms} * interval '1 millisecond'`;

/** Every time is the database's own, so workers with different clocks agree. */
export class JobRepository {
  constructor(private readonly db: IunoDatabase) {}

  /** `created` is false when this work was accepted before. */
  async enqueue({ type, payload, maxAttempts, dedupeKey, userId, delayMs = 0, traceId: askedBy }: NewJob): Promise<{ id: string; created: boolean }> {
    const [added] = await this.db
      .insert(jobs)
      .values({ type, payload, maxAttempts, dedupeKey: dedupeKey ?? null, userId: userId ?? null, runAfter: inMs(delayMs), traceId: askedBy ?? currentTraceId })
      .onConflictDoNothing({ target: [jobs.type, jobs.dedupeKey] })
      .returning({ id: jobs.id });
    if (added !== undefined) return { id: added.id, created: true };
    const [existing] = await this.db.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.type, type), eq(jobs.dedupeKey, dedupeKey ?? "")));
    if (existing === undefined) throw new Error("The job was neither added nor found");
    return { id: existing.id, created: false };
  }

  /**
   * Starts the next attempt, or answers undefined when there is nothing to do:
   * the job is finished, not due yet, or another worker has it.
   */
  async claim(id: string, leaseMsOf: (type: string) => number): Promise<ClaimedJob | undefined> {
    return this.db.transaction(async (transaction) => {
      const [due] = await transaction
        .select({ type: jobs.type, waitedMs: sql`extract(epoch from now() - ${jobs.runAfter}) * 1000`.mapWith((ms) => Math.round(Number(ms))) })
        .from(jobs)
        .where(and(eq(jobs.id, id), eq(jobs.status, "queued"), sql`${jobs.runAfter} <= now()`))
        .for("update", { skipLocked: true });
      if (due === undefined) return undefined;
      const [claimed] = await transaction
        .update(jobs)
        .set({ status: "running", attempts: sql`${jobs.attempts} + 1`, lockedUntil: inMs(leaseMsOf(due.type)) })
        .where(eq(jobs.id, id))
        .returning({ id: jobs.id, type: jobs.type, payload: jobs.payload, userId: jobs.userId, attempt: jobs.attempts, maxAttempts: jobs.maxAttempts, traceId });
      if (claimed === undefined) return undefined;
      await transaction.insert(jobAttempts).values({ jobId: id, number: claimed.attempt });
      return { ...claimed, waitedMs: due.waitedMs };
    });
  }

  /** False when this attempt was given up as lost in the meantime. */
  async succeed(id: string, attempt: number): Promise<boolean> {
    return this.finish(id, attempt, { status: "succeeded", errorCode: null }, "succeeded");
  }

  /** Without `retryInMs` the job goes to the dead letters, where it stays for somebody to look at. */
  async fail(id: string, attempt: number, errorCode: string, retryInMs?: number): Promise<boolean> {
    return this.finish(id, attempt, { status: retryInMs === undefined ? "dead" : "queued", errorCode, ...(retryInMs === undefined ? {} : { retryInMs }) }, "failed");
  }

  private async finish(
    id: string,
    attempt: number,
    { status, errorCode, retryInMs }: { status: "succeeded" | "dead" | "queued"; errorCode: string | null; retryInMs?: number },
    attemptStatus: "succeeded" | "failed",
  ): Promise<boolean> {
    return this.db.transaction(async (transaction) => {
      const changed = await transaction
        .update(jobs)
        .set({ status, errorCode, lockedUntil: null, ...(status === "queued" ? { runAfter: inMs(retryInMs ?? 0) } : { finishedAt: sql`now()` }) })
        // A worker that was given up must not decide about the attempt that replaced it.
        .where(and(eq(jobs.id, id), eq(jobs.status, "running"), eq(jobs.attempts, attempt)))
        .returning({ id: jobs.id });
      if (changed.length === 0) return false;
      await transaction
        .update(jobAttempts)
        .set({ status: attemptStatus, errorCode, finishedAt: sql`now()` })
        .where(and(eq(jobAttempts.jobId, id), eq(jobAttempts.number, attempt)));
      return true;
    });
  }

  /** Gives up workers that are over their time. Answers the jobs that may start again, and those that may not. */
  async recoverLost(): Promise<{ queued: LostJob[]; dead: LostJob[] }> {
    return this.db.transaction(async (transaction) => {
      const mayRetry = sql`${jobs.attempts} < ${jobs.maxAttempts}`;
      const recovered = await transaction
        .update(jobs)
        .set({
          status: sql`case when ${mayRetry} then 'queued' else 'dead' end`,
          errorCode: WORKER_LOST,
          lockedUntil: null,
          runAfter: sql`now()`,
          finishedAt: sql`case when ${mayRetry} then null else now() end`,
        })
        .where(and(eq(jobs.status, "running"), sql`${jobs.lockedUntil} < now()`))
        .returning({ id: jobs.id, status: jobs.status, type: jobs.type, payload: jobs.payload, userId: jobs.userId, traceId });
      if (recovered.length === 0) return { queued: [], dead: [] };
      await transaction
        .update(jobAttempts)
        .set({ status: "lost", errorCode: WORKER_LOST, finishedAt: sql`now()` })
        .where(and(inArray(jobAttempts.jobId, recovered.map(({ id }) => id)), eq(jobAttempts.status, "running")));
      const withStatus = (wanted: string) => recovered.filter(({ status }) => status === wanted).map(({ id, type, payload, userId, traceId: own }) => ({ id, type, payload, userId, traceId: own }));
      return { queued: withStatus("queued"), dead: withStatus("dead") };
    });
  }

  /** Jobs that nobody started although they are due, so their message must have been lost. */
  async findOverdue(graceMs: number, limit = 100): Promise<string[]> {
    const rows = await this.db
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(eq(jobs.status, "queued"), lt(jobs.runAfter, inMs(-graceMs))))
      .orderBy(asc(jobs.runAfter))
      .limit(limit);
    return rows.map(({ id }) => id);
  }
}

export type JobCounts = { waiting: number; running: number; retrying: number; overdue: number; dead: number };
/** Without the payload: whoever looks at failures does not need to know about what. */
export type DeadJobRow = Pick<typeof jobs.$inferSelect, "id" | "type" | "errorCode" | "attempts"> & { traceId: string; failedAt: Date; recoveredAt: Date | null };

/** What one user may see of the jobs, and start again: their own, and those for the data that everyone shares. */
export class JobOverviewRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly userId: string,
  ) {}

  async count({ overdueMs }: { overdueMs: number }): Promise<JobCounts> {
    const isQueued = sql`${jobs.status} = 'queued'`;
    const countWhere = (condition: ReturnType<typeof sql>) => sql`count(*) filter (where ${condition})`.mapWith(Number);
    const [row] = await this.db
      .select({
        waiting: countWhere(isQueued),
        running: countWhere(sql`${jobs.status} = 'running'`),
        retrying: countWhere(sql`${isQueued} and ${jobs.attempts} > 0 and ${jobs.runAfter} > now()`),
        overdue: countWhere(sql`${isQueued} and ${jobs.runAfter} < ${inMs(-overdueMs)}`),
        dead: countWhere(sql`${jobs.status} = 'dead'`),
      })
      .from(jobs)
      .where(this.isVisible());
    return row!;
  }

  /** When a job of this type was last accepted. */
  async findLastStart(type: string): Promise<Date | null> {
    const [row] = await this.db.select({ at: max(jobs.createdAt) }).from(jobs).where(and(this.isVisible(), eq(jobs.type, type)));
    return row?.at ?? null;
  }

  /** The newest first. Work in `recurring` makes up for an earlier failure when it succeeds later for everything. */
  async listDead({ limit, recurring }: { limit: number; recurring: readonly string[] }): Promise<DeadJobRow[]> {
    const rows = await this.db
      .select({
        id: jobs.id, type: jobs.type, errorCode: jobs.errorCode, attempts: jobs.attempts, traceId, failedAt: jobs.finishedAt,
        // Written out: Drizzle leaves the table out of a column here, which would then be one of `later`.
        recoveredAt: sql<string | null>`(
          select min(later.finished_at) from ${jobs} as later
          where later.type = jobs.type and later.status = 'succeeded' and later.finished_at > jobs.finished_at
            and later.payload = '{}'::jsonb and (later.user_id is null or later.user_id = jobs.user_id)
        )`,
      })
      .from(jobs)
      .where(and(this.isVisible(), eq(jobs.status, "dead")))
      .orderBy(desc(jobs.finishedAt), desc(jobs.id))
      .limit(limit);
    return rows.map(({ failedAt, recoveredAt, ...row }) => ({ ...row, failedAt: failedAt!, recoveredAt: recoveredAt === null || !recurring.includes(row.type) ? null : new Date(recoveredAt) }));
  }

  async find(id: string): Promise<(Pick<typeof jobs.$inferSelect, "id" | "type" | "status" | "errorCode" | "finishedAt"> & { traceId: string }) | undefined> {
    const [row] = await this.db
      .select({ id: jobs.id, type: jobs.type, status: jobs.status, errorCode: jobs.errorCode, finishedAt: jobs.finishedAt, traceId })
      .from(jobs)
      .where(and(this.isVisible(), eq(jobs.id, id)));
    return row;
  }

  /** The newest job of a type: whether it is still going on, and when it was accepted and ended. */
  async findLatest(type: string): Promise<{ isUnderWay: boolean; createdAt: Date; finishedAt: Date | null } | undefined> {
    const [row] = await this.db
      .select({
        // One that failed and waits for its next try keeps nobody from asking now.
        isUnderWay: sql<boolean>`${jobs.status} = 'running' or (${jobs.status} = 'queued' and ${jobs.attempts} = 0)`,
        createdAt: jobs.createdAt,
        finishedAt: jobs.finishedAt,
      })
      .from(jobs)
      .where(and(this.isVisible(), eq(jobs.type, type)))
      .orderBy(desc(jobs.createdAt), desc(jobs.id))
      .limit(1);
    return row;
  }

  /** Allows a job that was given up one more attempt. False when it is not given up any more. */
  async revive(id: string): Promise<boolean> {
    const revived = await this.db
      .update(jobs)
      .set({ status: "queued", maxAttempts: sql`${jobs.attempts} + 1`, runAfter: sql`now()`, finishedAt: null })
      .where(and(this.isVisible(), eq(jobs.id, id), eq(jobs.status, "dead")))
      .returning({ id: jobs.id });
    return revived.length > 0;
  }

  private isVisible() {
    return or(isNull(jobs.userId), eq(jobs.userId, this.userId));
  }
}

/** Dead letters stay longer, because somebody has to look at them. */
export async function deleteOldJobs(db: IunoDatabase): Promise<number> {
  const deleted = await db
    .delete(jobs)
    .where(or(
      and(eq(jobs.status, "succeeded"), sql`${jobs.finishedAt} < now() - interval '7 days'`),
      and(eq(jobs.status, "dead"), sql`${jobs.finishedAt} < now() - interval '90 days'`),
    ))
    .returning({ id: jobs.id });
  return deleted.length;
}
