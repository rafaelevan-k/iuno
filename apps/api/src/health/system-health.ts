import { HealthCodeSchema, PROBLEM_CODES, type AiObstacle, type DegradedMode, type FailedJob, type RetriedJob, type SystemHealth } from "@iuno/contracts";
import { AiUsageRepository, JobOverviewRepository, SyncRepository, type IunoDatabase } from "@iuno/db";

import type { AiUsageOperations } from "../ai/usage.js";
import type { DataSourceOperations } from "../data-sources/service.js";
import { ApiError } from "../http/errors.js";
import { DELETE_EXPIRED_RECORDS, recurringJobs } from "../jobs/definitions.js";
import type { FailedJobs } from "../jobs/jobs.js";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** What waits longer than this was not started, although `tick` looks every minute. */
const OVERDUE_MS = 10 * MINUTE_MS;
/** Something starts every hour, so by now two have been missed. */
const STOPPED_AFTER_MS = 2 * 60 * MINUTE_MS;
/** Long enough to see how it ended, so that nobody presses the button over and over. */
const RETRY_AFTER_MS = MINUTE_MS;
const LISTED_JOBS = 50;
/** An older answer says nothing about how the provider is doing now. */
const AI_OUTCOME_COUNTS_MS = DAY_MS;

/** The user decided this, so nothing is broken. */
const CHOSEN: ReadonlySet<AiObstacle | null> = new Set([null, "turned_off", "no_consent"]);
/** The provider is out of order or refuses, whatever the question was. */
const PROVIDER_FAILURES: ReadonlySet<string> = new Set(["timeout", "rate_limited", "unavailable", "quota_exhausted", "not_authorized", "invalid_request"]);

const recurringTypes = recurringJobs.map(({ type }) => type);
/** A stored code should never be anything else, but this is the last door before it is shown. */
const safeCode = (code: string | null) => HealthCodeSchema.catch("UNEXPECTED").parse(code);
/** The same as what a job writes to the audit trail. */
const traceIdOf = (jobId: string) => `job:${jobId}`;

export interface SystemHealthOperations {
  get(): Promise<SystemHealth>;
  retryJob(jobId: string): Promise<RetriedJob>;
}

type Dependencies = {
  dataSources: DataSourceOperations;
  aiUsage: AiUsageOperations;
  jobs: Partial<FailedJobs> | undefined;
  hasJournalKeys: boolean;
  hasPushKey: boolean;
};

/** What failed, what waits, and what does less than it could. It only tells codes and times, never what was worked on. */
export class SystemHealthService implements SystemHealthOperations {
  private readonly jobs: JobOverviewRepository;

  constructor(
    private readonly db: IunoDatabase,
    private readonly userId: string,
    private readonly given: Dependencies,
  ) {
    this.jobs = new JobOverviewRepository(db, userId);
  }

  async get(): Promise<SystemHealth> {
    const now = new Date();
    const usage = new AiUsageRepository(this.db, this.userId);
    const { month, obstacle, model, budget } = await this.given.aiUsage.get();
    const { dead, ...counts } = await this.jobs.count({ overdueMs: OVERDUE_MS });
    const lastScheduledAt = await this.jobs.findLastStart(DELETE_EXPIRED_RECORDS);
    const { conflictCount, oldestConflictAt, rejected } = await new SyncRepository(this.db, this.userId).summarize();
    const { providers } = await this.given.dataSources.overview();
    const lastOutcome = await usage.findLastOutcome();
    const toFailure = ({ code, count, latestAt }: { code: string | null; count: number; latestAt: Date }) => ({ code: safeCode(code), count, latestAt: latestAt.toISOString() });

    const modes: Record<DegradedMode, boolean> = {
      background_work_stopped: lastScheduledAt === null || now.getTime() - lastScheduledAt.getTime() > STOPPED_AFTER_MS || counts.overdue > 0,
      price_source_down: providers.some(({ status }) => status === "paused"),
      ai_unavailable: !CHOSEN.has(obstacle),
      ai_provider_failing: obstacle === null && lastOutcome !== undefined && lastOutcome.provider === model.provider.id
        && PROVIDER_FAILURES.has(lastOutcome.outcome) && now.getTime() - lastOutcome.at.getTime() < AI_OUTCOME_COUNTS_MS,
      journal_unavailable: !this.given.hasJournalKeys,
      push_unavailable: !this.given.hasPushKey,
    };
    return {
      checkedAt: now.toISOString(),
      degraded: (Object.keys(modes) as DegradedMode[]).filter((mode) => modes[mode]),
      jobs: {
        lastScheduledAt: lastScheduledAt?.toISOString() ?? null,
        ...counts,
        failedCount: dead,
        failed: (await this.jobs.listDead({ limit: LISTED_JOBS, recurring: recurringTypes })).map(({ id, type, errorCode, attempts, failedAt, recoveredAt }): FailedJob => ({
          id, type: safeCode(type), errorCode: safeCode(errorCode), traceId: traceIdOf(id), attempts,
          failedAt: failedAt.toISOString(),
          recoveredAt: recoveredAt?.toISOString() ?? null,
          ...this.retryOf({ type, errorCode, failedAt }, now),
        })),
      },
      sync: { conflictCount, oldestConflictAt: oldestConflictAt?.toISOString() ?? null, rejected: rejected.map(toFailure) },
      ai: { month, obstacle, model, budget, failures: (await usage.countFailuresSince(new Date(now.getTime() - 7 * DAY_MS))).map(toFailure) },
    };
  }

  async retryJob(jobId: string): Promise<RetriedJob> {
    const { startAgain } = this.given.jobs ?? {};
    if (startAgain === undefined) throw new ApiError(PROBLEM_CODES.serviceUnavailable);
    const job = await this.jobs.find(jobId);
    if (job === undefined) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Pekerjaan ini tidak ditemukan.");
    const notFailed = () => new ApiError(PROBLEM_CODES.jobConflict, "Pekerjaan ini tidak sedang gagal, jadi tidak perlu dicoba lagi.");
    if (job.status !== "dead" || job.finishedAt === null) throw notFailed();
    const now = new Date();
    const { retry, retryAvailableAt } = this.retryOf({ ...job, failedAt: job.finishedAt }, now);
    if (retry === "ask_again") throw new ApiError(PROBLEM_CODES.jobConflict, "Mulai lagi dari halaman tempat kamu memintanya.");
    if (retry === "pointless") throw new ApiError(PROBLEM_CODES.jobConflict, "Mencoba lagi akan gagal dengan cara yang sama.");
    if (retry === "too_soon") {
      const seconds = Math.ceil((Date.parse(retryAvailableAt!) - now.getTime()) / 1_000);
      throw new ApiError(PROBLEM_CODES.rateLimitExceeded, "Pekerjaan ini baru saja gagal. Tunggu sebentar sebelum mencobanya lagi.", undefined, { retryAfterSeconds: Math.max(seconds, 1) });
    }
    if (!await this.jobs.revive(jobId)) throw notFailed();
    await startAgain.call(this.given.jobs, jobId);
    return { id: jobId, type: safeCode(job.type), traceId: traceIdOf(jobId) };
  }

  private retryOf({ type, errorCode, failedAt }: { type: string; errorCode: string | null; failedAt: Date }, now: Date): Pick<FailedJob, "retry" | "retryAvailableAt"> {
    const retry = this.given.jobs?.retryOf?.(type, errorCode) ?? "pointless";
    const availableAt = new Date(failedAt.getTime() + RETRY_AFTER_MS);
    return retry === "available" && availableAt > now ? { retry: "too_soon", retryAvailableAt: availableAt.toISOString() } : { retry, retryAvailableAt: null };
  }
}
