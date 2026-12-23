import { deleteExpiredIdempotencyRecords, deleteExpiredImportPreviews, deleteOldDataFetches, deleteOldJobs, type IunoDatabase } from "@iuno/db";
import { z } from "zod";

import { refreshPrices } from "../data-sources/price-refresh.js";
import { AUTOMATIC_PRICE_PROVIDERS } from "../data-sources/providers.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { defineJob, type JobDefinition } from "./job.js";
import type { RecurringJob } from "./jobs.js";

const NoPayloadSchema = z.strictObject({});

export const DELETE_EXPIRED_RECORDS = "delete_expired_records";
export const REFRESH_PRICES = "refresh_prices";

/** Every kind of job this API knows. */
export const createJobDefinitions = (db: IunoDatabase, priceProviders = AUTOMATIC_PRICE_PROVIDERS): JobDefinition[] => [
  defineJob({
    type: DELETE_EXPIRED_RECORDS,
    payload: NoPayloadSchema,
    run: async () => {
      // The first two hold financial data, so they must not outlive their use.
      await deleteExpiredIdempotencyRecords(db);
      await deleteExpiredImportPreviews(db);
      await deleteOldDataFetches(db);
      await deleteOldJobs(db);
    },
  }),
  defineJob({
    type: REFRESH_PRICES,
    payload: NoPayloadSchema,
    timeoutMs: 10 * 60_000,
    // A source that fails is recorded where the user can see it, and the next
    // hour asks again, so only a failure of Iuno itself counts as one here.
    run: async (_payload, { jobId, signal }) => refreshPrices({ db, providers: priceProviders }, { traceId: `job:${jobId}`, signal }),
  }),
];

/** "2026-12-23T08", in UTC. */
const hourOf = (now: Date) => now.toISOString().slice(0, 13);

const FIRST_PRICE_HOUR = 17;

/**
 * Hourly from 17.00 until midnight in Jakarta on weekdays, once the exchange has
 * closed. Each hour only asks for what is still missing. Null at other times.
 */
export function pricePeriodOf(now: Date): string | null {
  const date = jakartaDateOf(now);
  const hour = (now.getUTCHours() + 7) % 24;
  const isWeekend = [0, 6].includes(new Date(date).getUTCDay());
  return isWeekend || hour < FIRST_PRICE_HOUR ? null : `${date}T${hour}`;
}

export const recurringJobs: RecurringJob[] = [
  { type: DELETE_EXPIRED_RECORDS, periodOf: hourOf },
  { type: REFRESH_PRICES, periodOf: pricePeriodOf },
];
