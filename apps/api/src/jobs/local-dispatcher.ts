import { setTimeout as wait } from "node:timers/promises";

import { reportError } from "@iuno/telemetry/node";
import type { CreateJobDispatcher } from "./jobs.js";

/** Time for running jobs to end when the process stops. What does not make it is recovered at the next start. */
const CLOSE_TIMEOUT_MS = 5_000;
/** Longer than any retry. A job that is not due when its timer ends is found by `tick`. */
const LONGEST_TIMER_MS = 86_400_000;

/** Runs jobs in this process, for development and for a single server that keeps running. */
export const createLocalDispatcher: CreateJobDispatcher = (run) => {
  const timers = new Set<NodeJS.Timeout>();
  const running = new Set<Promise<unknown>>();
  let closed = false;

  return {
    dispatch: async (jobId, delayMs) => {
      if (closed) return;
      const timer = setTimeout(() => {
        timers.delete(timer);
        const work = run(jobId)
          .catch((error: unknown) => reportError("job_not_run", error, { jobId }))
          .finally(() => running.delete(work));
        running.add(work);
      }, Math.min(delayMs, LONGEST_TIMER_MS));
      timers.add(timer);
    },
    close: async () => {
      closed = true;
      for (const timer of timers) clearTimeout(timer);
      await Promise.race([Promise.all(running), wait(CLOSE_TIMEOUT_MS, undefined, { ref: false })]);
    },
  };
};
