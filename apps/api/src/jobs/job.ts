import type { z } from "zod";

export type JobContext = {
  jobId: string;
  /** Of the request that asked for this; the ID of the job itself when nobody did. */
  traceId: string;
  /** 1 for the first try. */
  attempt: number;
  /** The owner of the data; null for the data that everyone shares. */
  userId: string | null;
  /** Aborted when the job is over its time. */
  signal: AbortSignal;
};

export type JobFailure = Pick<JobContext, "jobId" | "traceId" | "userId"> & {
  /** Such as TIMEOUT; UNEXPECTED for an error that is not a JobError. */
  code: string;
  willRetry: boolean;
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
  /** Called after each attempt that failed, so that whoever waits for the job can be told. */
  onFailure: ((payload: Record<string, unknown>, failure: JobFailure) => Promise<void>) | undefined;
};

export function defineJob<Payload extends Record<string, unknown>>({ payload: schema, run, onFailure, ...definition }: {
  type: string;
  /** Identifiers only; everything else is read when the job runs. */
  payload: z.ZodType<Payload>;
  maxAttempts?: number;
  timeoutMs?: number;
  run: (payload: Payload, context: JobContext) => Promise<void>;
  onFailure?: (payload: Payload, failure: JobFailure) => Promise<void>;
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
    onFailure: onFailure && (async (stored, failure) => {
      const parsed = schema.safeParse(stored);
      if (parsed.success) await onFailure(parsed.data, failure);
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

/** Fails with TIMEOUT when the work takes longer. The work itself goes on unless `onExpired` stops it. */
export async function withinTime<Result>(limitMs: number, work: () => Promise<Result>, onExpired?: (error: JobError) => void): Promise<Result> {
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const error = new JobError("TIMEOUT");
      onExpired?.(error);
      reject(error);
    }, limitMs);
  });
  try {
    return await Promise.race([work(), expired]);
  } finally {
    clearTimeout(timer);
  }
}
