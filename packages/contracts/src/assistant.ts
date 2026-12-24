import { z } from "zod";

import { AiProviderReferenceSchema, ExplanationFallbackSchema } from "./ai.js";
import { createCursorPageSchema, CursorPaginationQuerySchema, MoneyAmountSchema } from "./schemas.js";

/** What an answer may be based on. The user chooses for each question. */
export const AssistantDataKindSchema = z.enum(["portfolio", "goals", "finances", "risk_profile", "journal"]);
export type AssistantDataKind = z.infer<typeof AssistantDataKindSchema>;

/** The journal only takes part when somebody says so. */
export const DEFAULT_ASSISTANT_DATA: readonly AssistantDataKind[] = ["portfolio", "goals", "finances", "risk_profile"];
export const MAX_QUESTION_LENGTH = 500;
/** After this many a new conversation has to be started. */
export const MAX_MESSAGES_PER_THREAD = 50;

export const AskAssistantSchema = z.strictObject({
  question: z.string().trim().min(3, "Tulis pertanyaannya.").max(MAX_QUESTION_LENGTH, `Paling panjang ${MAX_QUESTION_LENGTH} karakter.`),
  dataKinds: z.array(AssistantDataKindSchema).max(AssistantDataKindSchema.options.length)
    .refine((kinds) => new Set(kinds).size === kinds.length, "Setiap jenis data cukup disebut sekali.")
    .default([...DEFAULT_ASSISTANT_DATA]),
  /** What the question is about, for a question that does not name it. */
  instrumentId: z.uuid().nullable().default(null),
});
export type AskAssistant = z.infer<typeof AskAssistantSchema>;

export const AssistantThreadParamsSchema = z.strictObject({ threadId: z.uuid() });
export const AssistantMessageParamsSchema = z.strictObject({ messageId: z.uuid() });
export const AssistantThreadQuerySchema = CursorPaginationQuerySchema;

/** Says what was stored, not what was asked: this is kept for repeated requests. */
export const AssistantReceiptSchema = z.strictObject({ threadId: z.uuid(), messageId: z.uuid() });
export type AssistantReceipt = z.infer<typeof AssistantReceiptSchema>;

export const AssistantStatusSchema = z.enum(["pending", "running", "completed", "failed", "cancelled"]);
export type AssistantStatus = z.infer<typeof AssistantStatusSchema>;

/** In this order. Some questions are answered without the second one. */
export const AssistantStageSchema = z.enum(["data", "answer"]);
export type AssistantStage = z.infer<typeof AssistantStageSchema>;

/** Why there is no answer. The first ones are about AI, the last two about Iuno. */
export const AssistantFailureSchema = z.enum([...ExplanationFallbackSchema.exclude(["private_reason"]).options, "timeout", "error"]);
export type AssistantFailure = z.infer<typeof AssistantFailureSchema>;

/** Counts up from 1 per message, without gaps. */
const sequence = z.number().int().positive();
const at = z.iso.datetime();

/** Something that happened to a message. It never says what the answer is. */
export const AssistantEventSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("stage"), sequence, at, stage: AssistantStageSchema }),
  /** An attempt failed; the next one starts by itself. */
  z.strictObject({ type: z.literal("retrying"), sequence, at, reason: AssistantFailureSchema }),
  z.strictObject({ type: z.literal("completed"), sequence, at }),
  z.strictObject({ type: z.literal("failed"), sequence, at, reason: AssistantFailureSchema }),
  z.strictObject({ type: z.literal("cancelled"), sequence, at }),
]);
export type AssistantEvent = z.infer<typeof AssistantEventSchema>;

/** What a question is about. */
export const AssistantTopicSchema = z.enum(["portfolio", "holding", "scenario", "term", "recommendation"]);
export type AssistantTopic = z.infer<typeof AssistantTopicSchema>;

const AboutSchema = z.strictObject({ type: z.enum(["instrument", "goal"]), id: z.uuid(), name: z.string() });

/** One value, in the words in which it was sent. */
export const AssistantFactSchema = z.strictObject({
  /** Only means something within one message. */
  ref: z.string().regex(/^f[1-9]\d{0,2}$/),
  label: z.string().min(1),
  value: z.string().min(1),
  about: AboutSchema.nullable(),
  asOf: z.iso.datetime(),
  /** Where the price behind it came from; null when it follows from no price. */
  source: z.string().nullable(),
});
export type AssistantFact = z.infer<typeof AssistantFactSchema>;

/** Everything that left Iuno for a question, next to the question itself. */
export const AssistantSentSchema = z.strictObject({
  /** In the order in which they were asked. */
  providers: z.array(AiProviderReferenceSchema).min(1),
  dataKinds: z.array(AssistantDataKindSchema),
  facts: z.array(AssistantFactSchema),
  /** Entries whose text was sent. */
  journal: z.array(z.strictObject({ ref: z.string().regex(/^j[1-9]\d{0,2}$/), id: z.uuid(), writtenAt: z.iso.datetime() })),
  /** Explanations of Iuno itself, which are the same for everybody. */
  terms: z.array(z.strictObject({ ref: z.string().regex(/^t[1-9]\d{0,2}$/), term: z.string(), meaning: z.string() })),
  /** Earlier questions of the same conversation that went along. */
  earlierMessages: z.number().int().nonnegative(),
});
export type AssistantSent = z.infer<typeof AssistantSentSchema>;

/** `refs` name facts, journal entries, and terms in `sent`. */
export const AssistantStatementSchema = z.strictObject({ text: z.string().min(1).max(600), refs: z.array(z.string()) });
export type AssistantStatement = z.infer<typeof AssistantStatementSchema>;

export const AssistantGapSchema = z.strictObject({
  code: z.enum([
    /** The user switched this kind off. */
    "not_shared",
    /** Nothing was recorded yet. */
    "nothing_recorded",
    /** The journal needs a consent of its own, and entries that may be used. */
    "journal_not_allowed",
    /** A price is old, or there is none. */
    "price",
    /** Deposits are missing, so the cash and the shares are too low or too high. */
    "cash_incomplete",
    /** The question is about a holding, but does not say which one. */
    "which_instrument",
    /** Nothing in the catalog can be put next to it. */
    "nothing_to_compare",
    /** Iuno has no explanation of this term. */
    "unknown_term",
    /** The scenarios of Iuno do not cover this change. */
    "scenario_not_covered",
    /** There is more than was sent. */
    "shortened",
    /** Named by the model: the question asks for something that was not in the data. */
    "not_in_data",
  ]),
  /** The kind that it belongs to, if it belongs to one. */
  dataKind: AssistantDataKindSchema.nullable(),
  text: z.string().min(1).max(600),
});
export type AssistantGap = z.infer<typeof AssistantGapSchema>;

const missing = z.array(AssistantGapSchema);

export const AssistantAnswerSchema = z.discriminatedUnion("outcome", [
  z.strictObject({
    outcome: z.literal("answered"),
    topic: AssistantTopicSchema.exclude(["recommendation"]),
    /** The answer in short. */
    summary: AssistantStatementSchema,
    /** What the data says. */
    facts: z.array(AssistantStatementSchema),
    /** What seems to follow from it. Can be wrong while the facts are right. */
    inferences: z.array(AssistantStatementSchema),
    assumptions: z.array(AssistantStatementSchema),
    missing,
    /** What would end the reason to hold something. Only for a question about a holding. */
    watchFor: z.array(AssistantStatementSchema),
    /** Day on which to look at a holding again at the latest. */
    reviewOn: z.iso.date().nullable(),
    /** Questions that could come next. */
    followUps: z.array(z.string().min(1).max(200)),
    writtenBy: z.strictObject({ provider: AiProviderReferenceSchema, model: z.string(), prompt: z.string(), answer: z.string(), validator: z.string() }),
  }),
  /** The data that the question needs is not there. */
  z.strictObject({ outcome: z.literal("insufficient_data"), missing: missing.min(1) }),
  /** Asks for a recommendation, which only comes from the recommendation request. */
  z.strictObject({
    outcome: z.literal("recommendation"),
    /** What the question says, to start that request with. */
    amount: MoneyAmountSchema.nullable(),
    instrument: z.strictObject({ id: z.uuid(), name: z.string() }).nullable(),
  }),
  /** Not about the user's own investments. */
  z.strictObject({ outcome: z.literal("out_of_scope") }),
]);
export type AssistantAnswer = z.infer<typeof AssistantAnswerSchema>;

export const AssistantMessageSchema = z.strictObject({
  id: z.uuid(),
  threadId: z.uuid(),
  question: z.string(),
  /** What the user allowed. `sent` says what was really used. */
  dataKinds: z.array(AssistantDataKindSchema),
  instrument: z.strictObject({ id: z.uuid(), name: z.string() }).nullable(),
  askedAt: z.iso.datetime(),
  completedAt: z.iso.datetime().nullable(),
  status: AssistantStatusSchema,
  /** Set once the message failed. */
  failure: AssistantFailureSchema.nullable(),
  /** All of them so far, the same as the event stream sends. */
  events: z.array(AssistantEventSchema),
  /** Null as long as nothing was sent. Also there when no answer came back. */
  sent: AssistantSentSchema.nullable(),
  /** Set once the message is completed. */
  answer: AssistantAnswerSchema.nullable(),
});
export type AssistantMessage = z.infer<typeof AssistantMessageSchema>;

export const AssistantThreadItemSchema = z.strictObject({
  id: z.uuid(),
  /** The start of the first question. */
  title: z.string(),
  messageCount: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  lastAskedAt: z.iso.datetime(),
});
export type AssistantThreadItem = z.infer<typeof AssistantThreadItemSchema>;

export const AssistantThreadPageSchema = createCursorPageSchema(AssistantThreadItemSchema);
export type AssistantThreadPage = z.infer<typeof AssistantThreadPageSchema>;

/** Oldest message first. */
export const AssistantThreadSchema = AssistantThreadItemSchema.extend({ messages: z.array(AssistantMessageSchema).min(1) });
export type AssistantThread = z.infer<typeof AssistantThreadSchema>;

export const AssistantOptionsSchema = z.strictObject({
  dataKinds: z.array(z.strictObject({
    kind: AssistantDataKindSchema,
    isOnByDefault: z.boolean(),
    /** Null when it can be used now. */
    obstacle: z.enum([
      "nothing_recorded",
      /** `ai_journal_processing` is missing for the provider in use. */
      "no_consent",
      /** There are entries, but none that AI may use. */
      "no_allowed_entries",
    ]).nullable(),
  })),
  /** What one question costs in rupiah. Null while nobody wrote down what the model costs. */
  estimate: z.strictObject({
    typical: MoneyAmountSchema,
    /** True when it is the average of earlier ones, false when it is a guess. */
    isMeasured: z.boolean(),
    /** The most that Iuno allows for one, a second attempt included. */
    maximum: MoneyAmountSchema,
  }).nullable(),
});
export type AssistantOptions = z.infer<typeof AssistantOptionsSchema>;
