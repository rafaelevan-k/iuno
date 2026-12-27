import type { JournalKey } from "@iuno/config";
import { deleteExpiredDataExports, deleteExpiredIdempotencyRecords, deleteExpiredImportPreviews, deleteExpiredSignIns, deleteOldAiUsage, deleteOldConversations, deleteOldDataFetches, deleteOldJobs, deleteOldProductEvents, listUserIds, PUSH_NOTIFICATION, purgeDeletedBehaviorSignals, purgeDeletedJournalEntries, purgeSyncPayloads, type IunoDatabase } from "@iuno/db";
import type { PriceMaxAge } from "@iuno/domain/prices";
import { DEFAULT_SETTINGS } from "@iuno/domain/profile";
import { z } from "zod";

import { createAiRuntime, type AiRuntime } from "../ai/runtime.js";
import { answerQuestion, reportFailedAnswer } from "../assistant/answer.js";
import { AssistantCipher } from "../assistant/cipher.js";
import { ANSWER_QUESTION } from "../assistant/service.js";
import { DELETED_SIGNAL_DAYS, updateBehaviorSignals } from "../behavior/detection.js";
import { measurePriceAges, PRICES_FINAL_HOUR, refreshPrices } from "../data-sources/price-refresh.js";
import type { PriceSource } from "../data-sources/providers.js";
import { createDataExport, reportFailedExport } from "../exports/create.js";
import { CREATE_DATA_EXPORT } from "../exports/service.js";
import { calculateEveryMetric } from "../instruments/metrics.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { JournalCipher } from "../journal/cipher.js";
import { recordDailyValues } from "../portfolio/snapshots.js";
import { deleteDueAccounts } from "../profile/account-deletion.js";
import { pushNotification } from "../push/delivery.js";
import type { SendPush } from "../push/sender.js";
import { createRecommendation, reportFailedAttempt } from "../recommendations/create.js";
import { CREATE_RECOMMENDATION } from "../recommendations/service.js";
import { announceDueReviews } from "../reviews/reminders.js";
import { checkEveryAlert } from "../watchlist/alerts.js";
import { defineJob, JobError, type JobDefinition } from "./job.js";
import type { RecurringJob } from "./jobs.js";

const NoPayloadSchema = z.strictObject({});

export const DELETE_EXPIRED_RECORDS = "delete_expired_records";
export const DELETE_DUE_ACCOUNTS = "delete_due_accounts";
export const REFRESH_PRICES = "refresh_prices";
export const RECORD_PORTFOLIO_VALUES = "record_portfolio_values";
export const CHECK_ALERTS = "check_alerts";
export const CALCULATE_METRICS = "calculate_metrics";
/** For the owner of the job, or for everybody when it has none. */
export const DETECT_BEHAVIOR = "detect_behavior";

export const ANNOUNCE_REVIEWS = "announce_reviews";

/** Without IDs it is about the whole catalog. */
const MetricsPayloadSchema = z.strictObject({ instrumentIds: z.array(z.uuid()).optional() });

const RecommendationPayloadSchema = z.strictObject({ requestId: z.uuid() });
const QuestionPayloadSchema = z.strictObject({ messageId: z.uuid() });
const ExportPayloadSchema = z.strictObject({ exportId: z.uuid() });
const PushPayloadSchema = z.strictObject({ notificationId: z.uuid(), subscriptionId: z.uuid().optional() });

function ownerOf(userId: string | null): string {
  if (userId === null) throw new JobError("NO_OWNER", { retry: false });
  return userId;
}

/** Every kind of job this API knows. */
export const createJobDefinitions = (
  db: IunoDatabase,
  { priceSources = [], priceMaxAge, ai, journalKeys, sendPush }: { priceSources?: readonly PriceSource[]; priceMaxAge?: PriceMaxAge | undefined; ai?: AiRuntime | undefined; journalKeys?: readonly JournalKey[] | undefined; sendPush?: SendPush | undefined } = {},
): JobDefinition[] => [
  defineJob({
    type: DELETE_EXPIRED_RECORDS,
    payload: NoPayloadSchema,
    run: async () => {
      // The first three hold financial data, so they must not outlive their use.
      await deleteExpiredIdempotencyRecords(db);
      await deleteExpiredImportPreviews(db);
      await deleteExpiredDataExports(db, DEFAULT_SETTINGS.retentionDays.exports);
      await deleteExpiredSignIns(db);
      await deleteOldDataFetches(db);
      await deleteOldJobs(db);
      await purgeDeletedJournalEntries(db, DEFAULT_SETTINGS.retentionDays.deletedJournals);
      await purgeSyncPayloads(db, DEFAULT_SETTINGS.retentionDays.syncPayloads);
      await purgeDeletedBehaviorSignals(db, DELETED_SIGNAL_DAYS);
      await deleteOldProductEvents(db);
      await deleteOldAiUsage(db, DEFAULT_SETTINGS.retentionDays.aiUsageLogs);
      await deleteOldConversations(db, DEFAULT_SETTINGS.retentionDays.assistantConversations);
    },
  }),
  defineJob({
    type: DELETE_DUE_ACCOUNTS,
    payload: NoPayloadSchema,
    timeoutMs: 10 * 60_000,
    // It has no owner: a job of the user would be removed along with them.
    run: async (_payload, { signal }) => deleteDueAccounts(db, { signal }),
  }),
  defineJob({
    type: REFRESH_PRICES,
    payload: NoPayloadSchema,
    timeoutMs: 10 * 60_000,
    // A source that fails is recorded where the user can see it, and the next
    // hour asks again, so only a failure of Iuno itself counts as one here.
    run: async (_payload, { traceId, signal }) => {
      const context = { traceId, signal };
      await refreshPrices({ db, sources: priceSources }, context);
      await measurePriceAges(db);
      await checkEveryAlert(db, { ...context, maxAge: priceMaxAge });
      if (priceSources.length > 0) await calculateEveryMetric(db, { signal });
    },
  }),
  defineJob({
    type: CHECK_ALERTS,
    payload: NoPayloadSchema,
    run: async (_payload, { traceId, signal }) => {
      await measurePriceAges(db);
      await checkEveryAlert(db, { traceId, signal, maxAge: priceMaxAge });
    },
  }),
  defineJob({
    type: CALCULATE_METRICS,
    payload: MetricsPayloadSchema,
    timeoutMs: 10 * 60_000,
    run: async ({ instrumentIds }, { signal }) => calculateEveryMetric(db, { instrumentIds, signal }),
  }),
  defineJob({
    type: CREATE_RECOMMENDATION,
    payload: RecommendationPayloadSchema,
    maxAttempts: 3,
    timeoutMs: 3 * 60_000,
    run: async ({ requestId }, { traceId, userId, signal }) => createRecommendation(db, { requestId, userId: ownerOf(userId), traceId }, { priceMaxAge, ai, journalKeys, signal }),
    onFailure: async ({ requestId }, { traceId, userId, ...failure }) => reportFailedAttempt(db, { requestId, userId: ownerOf(userId), traceId }, failure),
  }),
  defineJob({
    type: ANSWER_QUESTION,
    payload: QuestionPayloadSchema,
    maxAttempts: 2,
    timeoutMs: 3 * 60_000,
    run: async ({ messageId }, { traceId, userId, signal }) => {
      if (journalKeys === undefined) throw new JobError("NO_ENCRYPTION_KEY", { retry: false });
      await answerQuestion(db, { messageId, userId: ownerOf(userId), traceId }, {
        ai: ai ?? createAiRuntime(), cipher: new AssistantCipher(journalKeys), journalCipher: new JournalCipher(journalKeys), priceMaxAge, signal,
      });
    },
    onFailure: async ({ messageId }, { traceId, userId, ...failure }) => reportFailedAnswer(db, { messageId, userId: ownerOf(userId), traceId }, failure),
  }),
  defineJob({
    type: CREATE_DATA_EXPORT,
    payload: ExportPayloadSchema,
    maxAttempts: 3,
    timeoutMs: 3 * 60_000,
    run: async ({ exportId }, { traceId, userId, signal }) => createDataExport(db, { exportId, userId: ownerOf(userId), traceId }, { journalKeys, signal }),
    onFailure: async ({ exportId }, { traceId, userId, ...failure }) => reportFailedExport(db, { exportId, userId: ownerOf(userId), traceId }, failure),
  }),
  defineJob({
    type: DETECT_BEHAVIOR,
    payload: NoPayloadSchema,
    timeoutMs: 10 * 60_000,
    run: async (_payload, { traceId, userId, signal }) => {
      const journalCipher = journalKeys && new JournalCipher(journalKeys);
      for (const id of userId === null ? await listUserIds(db) : [userId]) {
        if (signal.aborted) return;
        await updateBehaviorSignals(db, id, { traceId, journalCipher });
      }
    },
  }),
  defineJob({
    type: ANNOUNCE_REVIEWS,
    payload: NoPayloadSchema,
    run: async (_payload, { traceId, signal }) => announceDueReviews(db, { traceId, signal }),
  }),
  defineJob({
    type: PUSH_NOTIFICATION,
    payload: PushPayloadSchema,
    timeoutMs: 3 * 60_000,
    run: async (work, { traceId, userId, signal }) => {
      // Nobody can have subscribed without a key, so there is nobody to tell.
      if (sendPush !== undefined) await pushNotification(db, work, { userId: ownerOf(userId), traceId, send: sendPush, signal });
    },
  }),
  defineJob({
    type: RECORD_PORTFOLIO_VALUES,
    payload: NoPayloadSchema,
    timeoutMs: 10 * 60_000,
    run: async (_payload, { traceId, signal }) => {
      for (const userId of await listUserIds(db)) {
        if (signal.aborted) return;
        await recordDailyValues(db, userId, { traceId, priceMaxAge });
      }
    },
  }),
];

/** "2026-12-23T08", in UTC. */
const hourOf = (now: Date) => now.toISOString().slice(0, 13);

/** Between the two trading sessions. */
const MIDDAY_HOUR = 12;

/**
 * On weekdays at noon and hourly from 17.00 until midnight in Jakarta, once the
 * exchange has closed. Each run only asks for what is still missing.
 */
export function pricePeriodOf(now: Date): string | null {
  const date = jakartaDateOf(now);
  const hour = (now.getUTCHours() + 7) % 24;
  const isWeekend = [0, 6].includes(new Date(date).getUTCDay());
  return isWeekend || (hour !== MIDDAY_HOUR && hour < PRICES_FINAL_HOUR) ? null : `${date}T${hour}`;
}

export const recurringJobs: RecurringJob[] = [
  { type: DELETE_EXPIRED_RECORDS, periodOf: hourOf },
  { type: DELETE_DUE_ACCOUNTS, periodOf: hourOf },
  { type: REFRESH_PRICES, periodOf: pricePeriodOf },
  // Once the day is over in Jakarta, or when the API starts for the first time that day.
  { type: RECORD_PORTFOLIO_VALUES, periodOf: jakartaDateOf },
  // A price gets old and a review falls due without anything new coming in.
  { type: CHECK_ALERTS, periodOf: jakartaDateOf },
  // For what changed without a new price, such as the fees of a fund or a split.
  { type: CALCULATE_METRICS, periodOf: jakartaDateOf },
  // Time passes: evidence gets too old, and a holding old enough.
  { type: DETECT_BEHAVIOR, periodOf: jakartaDateOf },
  { type: ANNOUNCE_REVIEWS, periodOf: jakartaDateOf },
];
