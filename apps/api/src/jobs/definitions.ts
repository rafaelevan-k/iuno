import { deleteExpiredIdempotencyRecords, deleteExpiredImportPreviews, deleteOldJobs, type IunoDatabase } from "@iuno/db";
import { z } from "zod";

import { defineJob, type JobDefinition } from "./job.js";
import type { RecurringJob } from "./jobs.js";

const NoPayloadSchema = z.strictObject({});

export const DELETE_EXPIRED_RECORDS = "delete_expired_records";

/** Every kind of job this API knows. */
export const createJobDefinitions = (db: IunoDatabase): JobDefinition[] => [
  defineJob({
    type: DELETE_EXPIRED_RECORDS,
    payload: NoPayloadSchema,
    run: async () => {
      // The first two hold financial data, so they must not outlive their use.
      await deleteExpiredIdempotencyRecords(db);
      await deleteExpiredImportPreviews(db);
      await deleteOldJobs(db);
    },
  }),
];

/** "2026-12-23T08", in UTC. */
const hourOf = (now: Date) => now.toISOString().slice(0, 13);

export const recurringJobs: RecurringJob[] = [{ type: DELETE_EXPIRED_RECORDS, periodOf: hourOf }];
