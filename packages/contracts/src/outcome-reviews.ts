import { z } from "zod";

import { ConfidenceLevelSchema, RecommendationActionSchema, RecommendedInstrumentSchema } from "./recommendations.js";
import { createCursorPageSchema, CursorPaginationQuerySchema } from "./schemas.js";

const timestamp = z.iso.datetime({ offset: true });
const PercentSchema = z.string().regex(/^-?\d+(\.\d+)?$/);
const count = z.number().int().nonnegative();

/** What makes a decision a careful one, whatever came of it. */
export const ProcessCheckTypeSchema = z.enum(["budget", "risk", "thesis", "pause", "triggers"]);
export type ProcessCheckType = z.infer<typeof ProcessCheckTypeSchema>;

export const ProcessCheckSchema = z.strictObject({
  check: ProcessCheckTypeSchema,
  /** `unknown` when something was not written down at that moment. That does not count against the decision. */
  result: z.enum(["met", "not_met", "not_applicable", "unknown"]),
  text: z.string().min(1),
});
export type ProcessCheck = z.infer<typeof ProcessCheckSchema>;

/** Of what could be judged. The return is never part of it. */
export const ProcessScoreSchema = z.strictObject({
  met: count,
  assessed: z.number().int().positive(),
  percent: z.number().int().min(0).max(100),
  level: ConfidenceLevelSchema,
});
export type ProcessScore = z.infer<typeof ProcessScoreSchema>;

/** What became of one trade, apart from how it was decided. */
export const TradeOutcomeSchema = z.strictObject({
  transactionId: z.uuid(),
  side: z.enum(["buy", "sell"]),
  instrument: RecommendedInstrumentSchema,
  /** The period: from a purchase to the last known price, or as long as units that were sold had been held. */
  from: z.iso.date(),
  to: z.iso.date().nullable(),
  /** Null as long as there is no later price. */
  returnPercent: PercentSchema.nullable(),
  /** Of the instrument, over the same period; null when it has none. */
  benchmark: z.strictObject({ name: z.string().min(1), returnPercent: PercentSchema.nullable() }).nullable(),
  /** Shorter than the instrument is meant to be held, or than a year. */
  isShortPeriod: z.boolean(),
  /** How to read these numbers. */
  context: z.string().min(1),
});
export type TradeOutcome = z.infer<typeof TradeOutcomeSchema>;

/** What the user finds when looking back. */
export const ThesisStatusSchema = z.enum(["holds", "changed", "broken"]);
export type ThesisStatus = z.infer<typeof ThesisStatusSchema>;

export const OutcomeReviewStatusSchema = z.enum(["open", "completed"]);
export type OutcomeReviewStatus = z.infer<typeof OutcomeReviewStatusSchema>;

export const OutcomeReviewItemSchema = z.strictObject({
  id: z.uuid(),
  version: z.number().int().positive(),
  /** A journal entry with a review date, or a recommendation that was put off. */
  source: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("journal_entry"), journalEntryId: z.uuid(), writtenOn: z.iso.date() }),
    z.strictObject({ type: z.literal("decision"), decisionId: z.uuid(), decidedOn: z.iso.date() }),
  ]),
  status: OutcomeReviewStatusSchema,
  /** As a date in Jakarta. */
  dueOn: z.iso.date(),
  isDue: z.boolean(),
  completedAt: timestamp.nullable(),
  /** The thesis or the reason that the user wrote; null while its key is not on the server. */
  reasoning: z.string().nullable(),
  instrument: RecommendedInstrumentSchema.nullable(),
  recommendation: z.strictObject({ id: z.uuid(), action: RecommendationActionSchema, summary: z.string(), createdAt: timestamp }).nullable(),
  /** Null while it is open, or when too little could be judged. */
  score: ProcessScoreSchema.nullable(),
});
export type OutcomeReviewItem = z.infer<typeof OutcomeReviewItemSchema>;

export const OutcomeReviewSchema = OutcomeReviewItemSchema.extend({
  /** As it is known now, or as it was when the review was completed. */
  process: z.array(ProcessCheckSchema),
  /** Empty when nothing was bought or sold. */
  outcomes: z.array(TradeOutcomeSchema),
  answers: z.strictObject({
    thesisStatus: ThesisStatusSchema,
    triggersChecked: z.boolean(),
    /** Null as well while its key is not on the server; `hasLesson` tells the difference. */
    lesson: z.string().nullable(),
    hasLesson: z.boolean(),
  }).nullable(),
});
export type OutcomeReview = z.infer<typeof OutcomeReviewSchema>;

export const OutcomeReviewQuerySchema = CursorPaginationQuerySchema.extend({
  /** `due` is what is open and whose day has come. */
  status: z.enum(["due", "open", "completed"]).default("open"),
});
export type OutcomeReviewQuery = z.infer<typeof OutcomeReviewQuerySchema>;

/** What is due first comes first; of what is completed, the last one. */
export const OutcomeReviewPageSchema = createCursorPageSchema(OutcomeReviewItemSchema);
export type OutcomeReviewPage = z.infer<typeof OutcomeReviewPageSchema>;

/** Also replaces an earlier answer as a whole. */
export const CompleteOutcomeReviewSchema = z.strictObject({
  thesisStatus: ThesisStatusSchema,
  /** Whether the user looked at what would make the thesis invalid. */
  triggersChecked: z.boolean(),
  lesson: z.string().trim().min(3, "Tulis pelajarannya, minimal 3 huruf.").max(2_000).nullable().default(null),
  /** When to look back again, as a date in Jakarta. Only while the review is open. */
  nextReviewOn: z.iso.date().nullable().default(null),
});
export type CompleteOutcomeReview = z.infer<typeof CompleteOutcomeReviewSchema>;

/** A later date; the review date of a journal entry moves with it. */
export const PostponeOutcomeReviewSchema = z.strictObject({ dueOn: z.iso.date() });
export type PostponeOutcomeReview = z.infer<typeof PostponeOutcomeReviewSchema>;

/** Answers to changes are kept for a day, so they do not repeat what the user wrote. */
export const OutcomeReviewReceiptSchema = OutcomeReviewItemSchema.pick({ id: true, version: true, status: true, dueOn: true });
export type OutcomeReviewReceipt = z.infer<typeof OutcomeReviewReceiptSchema>;

/** How well decisions were made. Returns are left out on purpose: they do not tell that. */
export const DecisionQualitySchema = z.strictObject({
  open: count,
  due: count,
  nextDueOn: z.iso.date().nullable(),
  /** The rest is about what was completed since this day. */
  since: z.iso.date(),
  completed: count,
  /** How many of them have a score, and how many are needed for one over all of them. */
  scored: count,
  minimumScored: z.number().int().positive(),
  score: ProcessScoreSchema.nullable(),
  checks: z.array(z.strictObject({ check: ProcessCheckTypeSchema, met: count, assessed: count })),
  theses: z.strictObject({ holds: count, changed: count, broken: count }),
});
export type DecisionQuality = z.infer<typeof DecisionQualitySchema>;

export const OutcomeReviewParamsSchema = z.strictObject({ reviewId: z.uuid() });
