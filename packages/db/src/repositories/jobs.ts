import { and, asc, eq, inArray, lt, or, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { jobAttempts, jobs } from "../schema/core.js";

export type NewJob = {
  type: string;
  payload: Record<string, unknown>;
  maxAttempts: number;
  /** The same work is accepted once per key. */
  dedupeKey?: string;
  userId?: string;
  delayMs?: number;
};

export type ClaimedJob = { id: string; type: string; payload: Record<string, unknown>; userId: string | null; attempt: number; maxAttempts: number };

export type LostJob = Omit<ClaimedJob, "attempt" | "maxAttempts">;

/** The worker stopped without saying how it ended, such as after a restart. */
export const WORKER_LOST = "WORKER_LOST";

const inMs = (ms: number) => sql`now() + ${ms} * interval '1 millisecond'`;

/** Every time is the database's own, so workers with different clocks agree. */
export class JobRepository {
  constructor(private readonly db: IunoDatabase) {}

  /** `created` is false when this work was accepted before. */
  async enqueue({ type, payload, maxAttempts, dedupeKey, userId, delayMs = 0 }: NewJob): Promise<{ id: string; created: boolean }> {
    const [added] = await this.db
      .insert(jobs)
      .values({ type, payload, maxAttempts, dedupeKey: dedupeKey ?? null, userId: userId ?? null, runAfter: inMs(delayMs) })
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
        .select({ type: jobs.type })
        .from(jobs)
        .where(and(eq(jobs.id, id), eq(jobs.status, "queued"), sql`${jobs.runAfter} <= now()`))
        .for("update", { skipLocked: true });
      if (due === undefined) return undefined;
      const [claimed] = await transaction
        .update(jobs)
        .set({ status: "running", attempts: sql`${jobs.attempts} + 1`, lockedUntil: inMs(leaseMsOf(due.type)) })
        .where(eq(jobs.id, id))
        .returning({ id: jobs.id, type: jobs.type, payload: jobs.payload, userId: jobs.userId, attempt: jobs.attempts, maxAttempts: jobs.maxAttempts });
      if (claimed === undefined) return undefined;
      await transaction.insert(jobAttempts).values({ jobId: id, number: claimed.attempt });
      return claimed;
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
        .returning({ id: jobs.id, status: jobs.status, type: jobs.type, payload: jobs.payload, userId: jobs.userId });
      if (recovered.length === 0) return { queued: [], dead: [] };
      await transaction
        .update(jobAttempts)
        .set({ status: "lost", errorCode: WORKER_LOST, finishedAt: sql`now()` })
        .where(and(inArray(jobAttempts.jobId, recovered.map(({ id }) => id)), eq(jobAttempts.status, "running")));
      const withStatus = (wanted: string) => recovered.filter(({ status }) => status === wanted).map(({ id, type, payload, userId }) => ({ id, type, payload, userId }));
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
