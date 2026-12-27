import { WORKER_LOST, type ClaimedJob, type JobRepository, type LostJob, type NewJob } from "@iuno/db";
import { currentTraceId, inTrace, log, recordMetric, reportError, withSpan } from "@iuno/telemetry/node";

import { JobError, retryDelayMs, withinTime, type JobDefinition } from "./job.js";

/** Sees to it that `run(jobId)` is called after the delay. It may be called twice, or never when a message is lost. */
export type JobDispatcher = {
  dispatch: (jobId: string, delayMs: number) => Promise<void>;
  close?: () => Promise<void>;
};

export type CreateJobDispatcher = (run: (jobId: string) => Promise<unknown>) => JobDispatcher;

export type RecurringJob = {
  type: string;
  /** The period that `now` is in, such as a date. Each period gets one job; null means not now. */
  periodOf: (now: Date) => string | null;
};

export type EnqueueJob = Omit<NewJob, "maxAttempts" | "payload" | "traceId"> & { payload?: Record<string, unknown> };

export interface JobQueue {
  /** Stores the job first, so it runs even when starting it fails now. */
  enqueue(job: EnqueueJob): Promise<{ id: string; created: boolean }>;
}

/** Whether trying a job again by hand can help. `ask_again`: whoever waited for it was told, and starts it anew. */
export type JobRetry = "available" | "ask_again" | "pointless";

export interface FailedJobs {
  retryOf(type: string, errorCode: string | null): JobRetry;
  /** Starts a job that was made ready again. */
  startAgain(jobId: string): Promise<void>;
}

/** The job itself is wrong, so the same one fails again. */
const LASTING_FAILURES: ReadonlySet<string | null> = new Set(["INVALID_PAYLOAD", "NO_OWNER", "UNKNOWN_TYPE"]);

export type JobOutcome = "succeeded" | "retrying" | "dead" | "superseded" | "skipped";

/** Time after its deadline in which a worker can still report. */
const LEASE_MARGIN_MS = 30_000;
/** A message that is this late is not coming. */
const OVERDUE_MS = 120_000;

/**
 * The database decides what runs; the dispatcher only says when to look. That
 * makes a message that arrives twice harmless, and `tick` makes up for one that
 * never arrives.
 */
export class Jobs implements JobQueue, FailedJobs {
  private readonly dispatcher: JobDispatcher;
  private readonly definitions: ReadonlyMap<string, JobDefinition>;

  constructor(private readonly options: {
    repository: JobRepository;
    definitions: readonly JobDefinition[];
    recurring?: readonly RecurringJob[];
    createDispatcher: CreateJobDispatcher;
    /** No attempt may take longer than this, whatever its own limit is. */
    longestMs?: number;
    random?: () => number;
  }) {
    this.definitions = new Map(options.definitions.map((definition) => [definition.type, definition]));
    this.dispatcher = options.createDispatcher((jobId) => this.run(jobId));
  }

  async enqueue(job: EnqueueJob) {
    return this.store(job, currentTraceId());
  }

  private async store({ payload = {}, ...job }: EnqueueJob, traceId: string | undefined) {
    const definition = this.definitions.get(job.type);
    if (definition === undefined) throw new Error(`Unknown job type: ${job.type}`);
    const added = await this.options.repository.enqueue({ ...job, payload, maxAttempts: definition.maxAttempts, traceId });
    if (added.created) await this.dispatch(added.id, job.delayMs ?? 0);
    return added;
  }

  /** Runs one attempt. `skipped` when there is nothing to do, such as for a message that came twice. */
  async run(jobId: string): Promise<JobOutcome> {
    const { repository, random } = this.options;
    const job = await repository.claim(jobId, (type) => this.limitOf(this.definitions.get(type)) + LEASE_MARGIN_MS);
    if (job === undefined) return "skipped";
    const about = { jobId: job.id, jobType: job.type, attempt: job.attempt };
    return inTrace(job.traceId, () => withSpan("job", about, async (span) => {
      const startedAt = performance.now();
      const outcome = await this.attempt(job, random);
      const durationMs = Math.round(performance.now() - startedAt);
      span.add({ outcome });
      if (outcome === "retrying" || outcome === "dead") span.fail();
      recordMetric("job.duration", durationMs, { jobType: job.type, outcome });
      recordMetric("job.delay", job.waitedMs, { jobType: job.type });
      log(outcome === "retrying" ? "job_retried" : outcome === "dead" ? "job_given_up" : "job_completed", { ...about, outcome, durationMs, delayMs: job.waitedMs });
      return outcome;
    }));
  }

  private limitOf(definition: JobDefinition | undefined): number {
    return Math.min(definition?.timeoutMs ?? 0, this.options.longestMs ?? Infinity);
  }

  private async attempt(job: ClaimedJob, random: (() => number) | undefined): Promise<JobOutcome> {
    const { repository } = this.options;
    try {
      await this.perform(job);
    } catch (error) {
      const known = error instanceof JobError;
      const about = { jobId: job.id, jobType: job.type, attempt: job.attempt };
      if (known) log("job_failed", about, error);
      else reportError("job_failed", error, about);
      const code = known ? error.code : "UNEXPECTED";
      const retryInMs = (!known || error.retry) && job.attempt < job.maxAttempts ? retryDelayMs(job.attempt, random) : undefined;
      if (!await repository.fail(job.id, job.attempt, code, retryInMs)) return "superseded";
      await this.reportFailure(job, code, retryInMs !== undefined);
      if (retryInMs === undefined) return "dead";
      await this.dispatch(job.id, retryInMs);
      return "retrying";
    }
    return await repository.succeed(job.id, job.attempt) ? "succeeded" : "superseded";
  }

  retryOf(type: string, errorCode: string | null): JobRetry {
    const definition = this.definitions.get(type);
    if (definition === undefined || LASTING_FAILURES.has(errorCode)) return "pointless";
    return definition.onFailure === undefined ? "available" : "ask_again";
  }

  async startAgain(jobId: string): Promise<void> {
    await this.dispatch(jobId, 0);
  }

  /** Picks up what got stuck and starts what is due. Call it regularly; calling it twice does no harm. */
  async tick(now = new Date()): Promise<void> {
    const { repository, recurring = [] } = this.options;
    const { queued, dead } = await repository.recoverLost();
    for (const job of [...queued, ...dead]) {
      const willRetry = queued.includes(job);
      await inTrace(job.traceId, async () => {
        log(willRetry ? "job_retried" : "job_given_up", { jobId: job.id, jobType: job.type, errorCode: WORKER_LOST });
        await this.reportFailure(job, WORKER_LOST, willRetry);
      });
    }
    for (const id of new Set([...queued.map((job) => job.id), ...await repository.findOverdue(OVERDUE_MS)])) await this.dispatch(id, 0);
    for (const { type, periodOf } of recurring) {
      const period = periodOf(now);
      // Nobody asked for it, also when this very look was asked for from outside.
      if (period !== null) await this.store({ type, dedupeKey: period }, undefined);
    }
  }

  async close(): Promise<void> {
    await this.dispatcher.close?.();
  }

  private async perform({ id: jobId, type, payload, attempt, userId, traceId }: ClaimedJob) {
    const definition = this.definitions.get(type);
    if (definition === undefined) throw new JobError("UNKNOWN_TYPE", { retry: false });
    const controller = new AbortController();
    await withinTime(this.limitOf(definition), () => definition.run(payload, { jobId, traceId, attempt, userId, signal: controller.signal }), (error) => controller.abort(error));
  }

  private async reportFailure({ id: jobId, type, payload, userId, traceId }: LostJob, code: string, willRetry: boolean) {
    try {
      await this.definitions.get(type)?.onFailure?.(payload, { jobId, traceId, userId, code, willRetry });
    } catch (error) {
      reportError("job_failure_not_reported", error, { jobId, jobType: type });
    }
  }

  /** The job is stored, so a dispatch that fails only delays it until `tick` finds it. */
  private async dispatch(jobId: string, delayMs: number) {
    try {
      await this.dispatcher.dispatch(jobId, delayMs);
    } catch (error) {
      reportError("job_not_dispatched", error, { jobId });
    }
  }
}
