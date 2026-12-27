import { z } from "zod";

import { AiObstacleSchema, AiUsageSchema } from "./ai.js";
import { DataSourceOverviewSchema, IndicatorSchema } from "./data-sources.js";

const moment = z.iso.datetime({ offset: true });
const day = z.iso.date();
const count = z.int().nonnegative();

/** A name from the code of Iuno, never the text of an error. What does not look like one is shown as `UNEXPECTED`. */
export const HealthCodeSchema = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/);

/** Whether the automatic sources can be asked by hand now. */
export const PriceRefreshSchema = z.strictObject({
  status: z.enum([
    "available",
    /** Being asked now, or about to be. */
    "running",
    /** They were asked a moment ago. */
    "too_soon",
    /** Each of them failed too often, and is left alone for a while. */
    "paused",
    /** No calls are left for today in the plan of any of them. */
    "quota_used_up",
    /** Prices only come from people and files. */
    "no_source",
  ]),
  /** When it can be asked for again. Null when that is now, or does not depend on the time. */
  availableAt: moment.nullable(),
  /** When the last one ended, also one that Iuno started by itself. */
  lastFinishedAt: moment.nullable(),
});
export type PriceRefresh = z.infer<typeof PriceRefreshSchema>;

/** How old and how good the data of each source is. */
export const DataHealthSchema = z.strictObject({
  checkedAt: moment,
  /** Sources that are asked automatically. */
  providers: z.array(DataSourceOverviewSchema.shape.providers.element.extend({
    /** What came of asking over the last 7 days. */
    lastWeek: z.strictObject({
      /** Used, or the same as what was known. */
      used: count,
      /** Looked wrong, so somebody has to decide. */
      held: count,
      failed: count,
    }),
    /** Calls since midnight in GMT. Null without a limit. */
    quota: z.strictObject({ limit: z.int().positive(), used: count }).nullable(),
  })),
  prices: z.strictObject({
    trackedCount: count,
    validCount: count,
    staleCount: count,
    missingCount: count,
    /** Automatic prices that wait for somebody to look at them. */
    heldCount: count,
    /** Where the prices in use come from, the one with most of them first. */
    sources: z.array(z.strictObject({ name: z.string(), instrumentCount: z.int().positive(), staleCount: count, oldestDate: day, latestDate: day })),
  }),
  indicators: z.array(z.strictObject({
    indicator: IndicatorSchema,
    status: z.enum(["valid", "stale", "missing"]),
    date: day.nullable(),
    source: z.string().nullable(),
  })),
  refresh: PriceRefreshSchema,
});
export type DataHealth = z.infer<typeof DataHealthSchema>;

/** What does less than it could now. What the user turned off is not among them. */
export const DegradedModeSchema = z.enum([
  /** Nothing was started by the clock for hours: prices, alerts, and clean-up stand still. */
  "background_work_stopped",
  /** A source of prices is left alone after failures. The last known prices are shown, marked once they are old. */
  "price_source_down",
  /** Recommendations use the fixed sentences of Iuno, and the assistant cannot answer. `ai.obstacle` says why. */
  "ai_unavailable",
  /** The last request to the provider got no answer. Iuno still asks, and uses its fixed sentences without one. */
  "ai_provider_failing",
  /** Without a key for it, the journal, the assistant, and the export are off. */
  "journal_unavailable",
  /** Without a key for it, notifications only show in the app. */
  "push_unavailable",
]);
export type DegradedMode = z.infer<typeof DegradedModeSchema>;

export const FailedJobSchema = z.strictObject({
  id: z.uuid(),
  /** Such as `refresh_prices`. */
  type: HealthCodeSchema,
  errorCode: HealthCodeSchema,
  /** Finds it in the audit trail and in the logs. */
  traceId: z.string(),
  attempts: count,
  failedAt: moment,
  /** When work of this kind that runs by the clock succeeded later, so that nothing is left to do. */
  recoveredAt: moment.nullable(),
  retry: z.enum([
    "available",
    /** It failed a moment ago; `retryAvailableAt` says until when. */
    "too_soon",
    /** The user was told already, and starts it again where it was asked for. */
    "ask_again",
    /** It would fail the same way. */
    "pointless",
  ]),
  retryAvailableAt: moment.nullable(),
});
export type FailedJob = z.infer<typeof FailedJobSchema>;

const FailureCountSchema = z.strictObject({ code: HealthCodeSchema, count: z.int().positive(), latestAt: moment });

export const SystemHealthSchema = z.strictObject({
  checkedAt: moment,
  /** Empty when everything works. */
  degraded: z.array(DegradedModeSchema),
  /** Work in the background: that of the user, and that for the data everyone shares. */
  jobs: z.strictObject({
    /** When work was last started by the clock. Null when it never was. */
    lastScheduledAt: moment.nullable(),
    waiting: count,
    running: count,
    /** Among those waiting: failed before, and is tried again later. The others can start now. */
    retrying: count,
    /** Among those waiting: should have been started minutes ago. */
    overdue: count,
    /** Given up, in the last 90 days. */
    failedCount: count,
    /** The latest of them, the newest first. */
    failed: z.array(FailedJobSchema),
  }),
  /** What the server knows. Changes that never left a device are only known there. */
  sync: z.strictObject({
    conflictCount: count,
    oldestConflictAt: moment.nullable(),
    /** Changes that the server refused, by reason, the latest first. They changed nothing. */
    rejected: z.array(FailureCountSchema),
  }),
  ai: z.strictObject({
    month: AiUsageSchema.shape.month,
    obstacle: AiObstacleSchema.nullable(),
    model: AiUsageSchema.shape.model,
    budget: AiUsageSchema.shape.budget,
    /** Requests of the last 7 days without an answer that could be used, by reason, the latest first. */
    failures: z.array(FailureCountSchema),
  }),
});
export type SystemHealth = z.infer<typeof SystemHealthSchema>;

export const FailedJobParamsSchema = z.strictObject({ jobId: z.uuid() });
export const RetriedJobSchema = FailedJobSchema.pick({ id: true, type: true, traceId: true });
export type RetriedJob = z.infer<typeof RetriedJobSchema>;
