import { z } from "zod";

/** Figures about the economy that recommendations may refer to, in percent a year. */
export const IndicatorSchema = z.enum(["bi_rate", "inflation_yoy", "time_deposit_rate", "deposit_guarantee_rate"]);
export type Indicator = z.infer<typeof IndicatorSchema>;

/** Percent with at most four decimals; prices can also fall over a year. */
export const PercentSchema = z.string().regex(/^-?(0|[1-9]\d{0,2})(\.\d{1,4})?$/, "Isi persen, misalnya 4.75.");

const SourceSchema = z.string().trim().min(2).max(200);

export const RecordIndicatorSchema = z.strictObject({
  indicator: IndicatorSchema,
  /** The day it applies from, or the last day of the period it describes. */
  date: z.iso.date(),
  value: PercentSchema,
  source: SourceSchema,
});
export type RecordIndicator = z.infer<typeof RecordIndicatorSchema>;

export const IndicatorValueSchema = z.strictObject({
  indicator: IndicatorSchema,
  date: z.iso.date(),
  value: PercentSchema,
  source: z.string(),
  /** Rises with every correction of the same day. */
  version: z.int().positive(),
  receivedAt: z.iso.datetime({ offset: true }),
});
export type IndicatorValue = z.infer<typeof IndicatorValueSchema>;

export const IndicatorOverviewSchema = z.strictObject({
  /** Every indicator, also those without a value yet. */
  items: z.array(z.strictObject({
    indicator: IndicatorSchema,
    status: z.enum(["valid", "stale", "missing"]),
    latest: IndicatorValueSchema.nullable(),
  })),
});
export type IndicatorOverview = z.infer<typeof IndicatorOverviewSchema>;

export const IndicatorParamsSchema = z.strictObject({ indicator: IndicatorSchema });
/** The latest day first; only the last correction of each day. */
export const IndicatorHistorySchema = z.strictObject({ items: z.array(IndicatorValueSchema) });
export type IndicatorHistory = z.infer<typeof IndicatorHistorySchema>;

/** A file with the columns `indikator`, `tanggal` (YYYY-MM-DD), and `nilai`. It is stored whole or not at all. */
export const ImportIndicatorsSchema = z.strictObject({ content: z.string().min(1).max(200_000), source: SourceSchema });
export type ImportIndicators = z.infer<typeof ImportIndicatorsSchema>;

export const IndicatorImportResultSchema = z.strictObject({ storedCount: z.int().nonnegative(), unchangedCount: z.int().nonnegative() });
export type IndicatorImportResult = z.infer<typeof IndicatorImportResultSchema>;

/** Why an automatic price was not used. */
export const HeldPriceReasonSchema = z.enum(["UNREADABLE", "OTHER_INSTRUMENT", "OTHER_SOURCE", "UNUSUAL_CHANGE", "WEEKEND", "UNKNOWN_INSTRUMENT"]);
export const ProviderFailureSchema = z.enum(["TIMEOUT", "UNAVAILABLE", "RATE_LIMITED", "UNAUTHORIZED", "BAD_RESPONSE"]);

const moment = z.iso.datetime({ offset: true });

export const DataSourceOverviewSchema = z.strictObject({
  /** Sources that are asked automatically. Without any, prices come from people and files only. */
  providers: z.array(z.strictObject({
    name: z.string(),
    /** `failing` still gets asked; `paused` is left alone until `pausedUntil`. */
    status: z.enum(["not_asked_yet", "working", "failing", "paused"]),
    lastSuccessAt: moment.nullable(),
    lastFailureAt: moment.nullable(),
    lastFailure: ProviderFailureSchema.nullable(),
    pausedUntil: moment.nullable(),
  })),
  prices: z.strictObject({
    trackedCount: z.int().nonnegative(),
    /** Instruments whose price is out of date or that have none. */
    outdated: z.array(z.strictObject({
      instrumentId: z.uuid(),
      name: z.string(),
      status: z.enum(["stale", "missing"]),
      latestDate: z.iso.date().nullable(),
    })),
    /** Automatic prices that somebody has to look at. */
    held: z.array(z.strictObject({ instrumentId: z.uuid(), name: z.string(), provider: z.string(), reason: HeldPriceReasonSchema, receivedAt: moment })),
  }),
});
export type DataSourceOverview = z.infer<typeof DataSourceOverviewSchema>;
