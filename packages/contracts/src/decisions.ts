import { z } from "zod";

import { RecommendationActionSchema, RecommendedInstrumentSchema } from "./recommendations.js";
import { createCursorPageSchema, CursorPaginationQuerySchema, MoneyAmountSchema, PortfolioTransactionTypeSchema } from "./schemas.js";

/** How the user says they feel. Only ever chosen by them, never derived. Words may be added, never taken out. */
export const EmotionSchema = z.enum(["calm", "confident", "excited", "unsure", "worried", "afraid", "rushed", "missing_out", "regretful"]);
export type Emotion = z.infer<typeof EmotionSchema>;

const timestamp = z.iso.datetime({ offset: true });
const emotion = EmotionSchema.nullable().default(null);
const reason = z.string().trim().min(3, "Tulis alasanmu, minimal 3 huruf.").max(1_000);

export const DecisionKindSchema = z.enum(["accept", "reject", "defer"]);
export type DecisionKind = z.infer<typeof DecisionKindSchema>;

/** Never records a transaction: the user buys outside Iuno and writes that down separately. */
export const RecordDecisionSchema = z.discriminatedUnion("decision", [
  z.strictObject({
    decision: z.literal("accept"),
    /** What the user is really going to use. Required when the recommendation is to buy. */
    actualAmount: MoneyAmountSchema.refine((value) => /[1-9]/.test(value), "Nominal harus lebih dari nol.").nullable().default(null),
    reason: reason.nullable().default(null),
    emotion,
  }),
  z.strictObject({ decision: z.literal("reject"), reason, emotion }),
  z.strictObject({
    decision: z.literal("defer"),
    reason,
    /** When to look at it again, as a date in Jakarta. */
    reviewOn: z.iso.date(),
    emotion,
  }),
]);
export type RecordDecision = z.infer<typeof RecordDecisionSchema>;

export const RecommendationDecisionSchema = z.strictObject({
  id: z.uuid(),
  decision: DecisionKindSchema,
  actualAmount: MoneyAmountSchema.nullable(),
  reason: z.string().nullable(),
  emotion: EmotionSchema.nullable(),
  reviewOn: z.iso.date().nullable(),
  decidedAt: timestamp,
});
export type RecommendationDecision = z.infer<typeof RecommendationDecisionSchema>;

/** The newest first; that one counts. Earlier ones are kept as they were. */
export const RecommendationDecisionListSchema = z.strictObject({ items: z.array(RecommendationDecisionSchema) });
export type RecommendationDecisionList = z.infer<typeof RecommendationDecisionListSchema>;

/** Everything of an entry; what is left out is cleared, the permission for AI included. */
export const WriteJournalEntrySchema = z.strictObject({
  /** Why the user does, or does not do, something. */
  thesis: z.string().trim().min(3, "Tulis tesismu, minimal 3 huruf.").max(5_000),
  /** What they think will happen. */
  expectation: z.string().trim().min(1).max(2_000).nullable().default(null),
  emotion,
  /** When to look back at it, as a date in Jakarta. */
  reviewOn: z.iso.date().nullable().default(null),
  instrumentId: z.uuid().nullable().default(null),
  transactionId: z.uuid().nullable().default(null),
  recommendationId: z.uuid().nullable().default(null),
  /** Lets AI read this entry. Consent to `ai_journal_processing` is needed as well. */
  aiAllowed: z.boolean().default(false),
});
export type WriteJournalEntry = z.infer<typeof WriteJournalEntrySchema>;

export const JournalEntrySchema = z.strictObject({
  id: z.uuid(),
  version: z.number().int().positive(),
  thesis: z.string(),
  expectation: z.string().nullable(),
  emotion: EmotionSchema.nullable(),
  reviewOn: z.iso.date().nullable(),
  instrument: RecommendedInstrumentSchema.nullable(),
  transaction: z.strictObject({ id: z.uuid(), type: PortfolioTransactionTypeSchema, grossAmount: MoneyAmountSchema, occurredAt: timestamp }).nullable(),
  recommendation: z.strictObject({ id: z.uuid(), action: RecommendationActionSchema, summary: z.string(), createdAt: timestamp }).nullable(),
  aiAllowed: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type JournalEntry = z.infer<typeof JournalEntrySchema>;

/**
 * What a change answers instead of the entry. Answers to changes are kept for a
 * day so that they can be repeated, and the text must not be stored readable.
 */
export const JournalReceiptSchema = z.strictObject({ id: z.uuid(), version: z.number().int().positive() });
export type JournalReceipt = z.infer<typeof JournalReceiptSchema>;

export const JournalQuerySchema = CursorPaginationQuerySchema.extend({
  /** Part of the thesis or the expectation, in any letter case. */
  search: z.string().trim().min(1).max(100).optional(),
  emotion: EmotionSchema.optional(),
  instrumentId: z.uuid().optional(),
  transactionId: z.uuid().optional(),
  recommendationId: z.uuid().optional(),
  /** `due`: only those whose review date has come. */
  review: z.enum(["all", "due"]).default("all"),
});
export type JournalQuery = z.infer<typeof JournalQuerySchema>;

/** The newest first. */
export const JournalPageSchema = createCursorPageSchema(JournalEntrySchema);
export type JournalPage = z.infer<typeof JournalPageSchema>;

export const JournalEntryParamsSchema = z.strictObject({ entryId: z.uuid() });
