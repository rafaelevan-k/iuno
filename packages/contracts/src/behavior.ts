import { z } from "zod";

import { ConfidenceLevelSchema, RecommendedInstrumentSchema } from "./recommendations.js";
import { BehaviorSignalTypeSchema, createCursorPageSchema, CursorPaginationQuerySchema, MoneyAmountSchema } from "./schemas.js";

const timestamp = z.iso.datetime({ offset: true });
const PercentSchema = z.string().regex(/^-?\d+(\.\d+)?$/);
const EvidenceKeySchema = z.string().min(1).max(100);

/** The same for every kind of evidence. */
const about = {
  /** Names this evidence when it is left out. */
  key: EvidenceKeySchema,
  /** False once the user said that it does not count. */
  counts: z.boolean(),
};
const aboutTrade = {
  ...about,
  /** As a date in Jakarta. */
  date: z.iso.date(),
  transactionId: z.uuid(),
  instrument: RecommendedInstrumentSchema,
};

/** One case that a signal rests on. What somebody felt is not repeated: it only tells where that was noted. */
export const BehaviorEvidenceSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("purchase_after_rise"), ...aboutTrade,
    /** Of the price, in the 30 days before. */
    risePercent: PercentSchema,
    /** Where a feeling of urgency was chosen; at least one of the two is there. */
    journalEntryId: z.uuid().nullable(),
    recommendationId: z.uuid().nullable(),
  }),
  z.strictObject({ kind: z.literal("quick_loss_sale"), ...aboutTrade, heldDays: z.number().int().nonnegative(), lossPercent: PercentSchema }),
  z.strictObject({ kind: z.literal("holding_without_thesis"), ...about, instrument: RecommendedInstrumentSchema, heldSince: z.iso.date() }),
  z.strictObject({
    kind: z.literal("recent_trend_trade"), ...aboutTrade, side: z.enum(["buy", "sell"]),
    /** Of the price, in the 90 days before, and in the time from a year before until then. */
    recentPercent: PercentSchema,
    earlierPercent: PercentSchema,
  }),
  z.strictObject({ kind: z.literal("purchase_above_risk_limit"), ...aboutTrade, riskLevel: z.number().int(), limit: z.number().int() }),
  z.strictObject({
    kind: z.literal("month_over_budget"), ...about,
    /** Such as 2026-12. */
    month: z.string().regex(/^\d{4}-\d{2}$/),
    /** Put in, less what was taken out. */
    deposited: MoneyAmountSchema,
    budget: MoneyAmountSchema,
    /** More than what the income leaves after the expenses. */
    exceedsRemainingCash: z.boolean(),
  }),
]);
export type BehaviorEvidence = z.infer<typeof BehaviorEvidenceSchema>;

export const BehaviorSignalStatusSchema = z.enum(["active", "confirmed", "corrected", "dismissed"]);
export type BehaviorSignalStatus = z.infer<typeof BehaviorSignalStatusSchema>;

/** A pattern in what the user did. It says something about decisions, never about the person. */
export const BehaviorSignalSchema = z.strictObject({
  id: z.uuid(),
  version: z.number().int().positive(),
  type: BehaviorSignalTypeSchema,
  /** What was seen. */
  summary: z.string().min(1),
  suggestion: z.string().min(1),
  /** What Iuno does because of it; null when it is not in force. */
  effect: z.string().min(1).nullable(),
  /** How sure the evidence makes, not how strong the pattern is. */
  confidence: ConfidenceLevelSchema,
  /** What the user said about it; `active` when nothing yet. */
  status: BehaviorSignalStatusSchema,
  note: z.string().nullable(),
  /** False once it was dismissed, has too little evidence left, or was switched off. */
  isInForce: z.boolean(),
  evidence: z.array(BehaviorEvidenceSchema),
  detectedAt: timestamp,
  updatedAt: timestamp,
});
export type BehaviorSignal = z.infer<typeof BehaviorSignalSchema>;

export const BehaviorSignalQuerySchema = CursorPaginationQuerySchema.extend({
  /** `all`: also what was dismissed or is over. */
  status: z.enum(["current", "all"]).default("current"),
});
export type BehaviorSignalQuery = z.infer<typeof BehaviorSignalQuerySchema>;

/** The newest first. */
export const BehaviorSignalPageSchema = createCursorPageSchema(BehaviorSignalSchema);
export type BehaviorSignalPage = z.infer<typeof BehaviorSignalPageSchema>;

/** Replaces an earlier correction as a whole. */
export const CorrectBehaviorSignalSchema = z.strictObject({
  /** All evidence that does not count. What is not in here counts, also when it was left out before. */
  excludedEvidence: z.array(EvidenceKeySchema).max(500),
  note: z.string().trim().min(1).max(500).nullable().default(null),
});
export type CorrectBehaviorSignal = z.infer<typeof CorrectBehaviorSignalSchema>;

/** Answers to changes are kept for a day, so they do not repeat what the signal says. */
export const BehaviorSignalReceiptSchema = BehaviorSignalSchema.pick({ id: true, version: true, status: true, isInForce: true });
export type BehaviorSignalReceipt = z.infer<typeof BehaviorSignalReceiptSchema>;

export const BehaviorSignalParamsSchema = z.strictObject({ signalId: z.uuid() });
