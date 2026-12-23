import type { z } from "zod";

export type JobContext = {
  jobId: string;
  /** 1 for the first try. */
  attempt: number;
  /** The owner of the data; null for the data that everyone shares. */
  userId: string | null;
  /** Aborted when the job is over its time. */
  signal: AbortSignal;
};

/**
 * One kind of work. `run` may happen again after a crash, even when it was
 * nearly done, so doing it twice must have the same result as doing it once.
 */
export type JobDefinition = {
  type: string;
  maxAttempts: number;
  timeoutMs: number;
  run: (payload: Record<string, unknown>, context: JobContext) => Promise<void>;
  /** Called once when no attempt is left, so that whoever waits for the job can be told. */
  onGivenUp: ((payload: Record<string, unknown>, context: Pick<JobContext, "jobId" | "userId">) => Promise<void>) | undefined;
};

export function defineJob<Payload extends Record<string, unknown>>({ payload: schema, run, onGivenUp, ...definition }: {
  type: string;
  /** Identifiers only; everything else is read when the job runs. */
  payload: z.ZodType<Payload>;
  maxAttempts?: number;
  timeoutMs?: number;
  run: (payload: Payload, context: JobContext) => Promise<void>;
  onGivenUp?: (payload: Payload, context: Pick<JobContext, "jobId" | "userId">) => Promise<void>;
}): JobDefinition {
  return {
    maxAttempts: 5,
    timeoutMs: 60_000,
    ...definition,
    run: async (stored, context) => {
      const parsed = schema.safeParse(stored);
      if (!parsed.success) throw new JobError("INVALID_PAYLOAD", { retry: false });
      await run(parsed.data, context);
    },
    onGivenUp: onGivenUp && (async (stored, context) => {
      const parsed = schema.safeParse(stored);
      if (parsed.success) await onGivenUp(parsed.data, context);
    }),
  };
}

/** Fails with a code that is safe to store. Without `retry` it goes straight to the dead letters. */
export class JobError extends Error {
  readonly retry: boolean;

  constructor(readonly code: string, { retry = true, cause }: { retry?: boolean; cause?: unknown } = {}) {
    super(code, cause === undefined ? undefined : { cause });
    this.name = "JobError";
    this.retry = retry;
  }
}

const FIRST_RETRY_MS = 30_000;
const LONGEST_RETRY_MS = 3_600_000;

/** Doubles with each attempt. The random half keeps jobs that failed together from all coming back together. */
export function retryDelayMs(attempt: number, random: () => number = Math.random): number {
  const longest = Math.min(FIRST_RETRY_MS * 2 ** (attempt - 1), LONGEST_RETRY_MS);
  return Math.round(longest / 2 + (random() * longest) / 2);
}
