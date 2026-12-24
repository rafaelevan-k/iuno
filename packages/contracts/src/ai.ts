import { z } from "zod";

import { MoneyAmountSchema } from "./schemas.js";

export const AiProviderReferenceSchema = z.strictObject({ id: z.string().min(1), name: z.string().min(1) });
export type AiProviderReference = z.infer<typeof AiProviderReferenceSchema>;

/** Why no model may be asked now. */
export const AiObstacleSchema = z.enum([
  /** The server has no key for the provider in use. */
  "not_configured",
  /** The user turned AI off in the settings. */
  "turned_off",
  /** No valid consent for the provider in use. */
  "no_consent",
  /** What is left of the monthly budget is too little for one more request. */
  "budget_used_up",
]);
export type AiObstacle = z.infer<typeof AiObstacleSchema>;

/** Why an explanation has the fixed sentences of Iuno instead of those of a model. */
export const ExplanationFallbackSchema = z.enum([
  ...AiObstacleSchema.options,
  /** Too slow, too busy, or out of order. */
  "provider_failed",
  /** The key was refused, or the account has no money left. */
  "account_problem",
  /** The model did not want to answer, or its answer did not match the facts. */
  "answer_rejected",
]);
export type ExplanationFallback = z.infer<typeof ExplanationFallbackSchema>;

const count = z.number().int().nonnegative();

/** What AI cost this month, in the time of Jakarta. Everything is an amount in rupiah. */
export const AiUsageSchema = z.strictObject({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  /** Null when a model may be asked now. */
  obstacle: AiObstacleSchema.nullable(),
  model: z.strictObject({ provider: AiProviderReferenceSchema, id: z.string(), name: z.string() }),
  budget: z.strictObject({
    limit: MoneyAmountSchema,
    /** Counts against the limit, `uncertain` included. */
    used: MoneyAmountSchema,
    /** The part that was set aside for requests that are still running, or whose cost the provider never told. */
    uncertain: MoneyAmountSchema,
    /** Never below zero. */
    remaining: MoneyAmountSchema,
  }),
  estimate: z.strictObject({
    /** For one recommendation. */
    typical: MoneyAmountSchema,
    /** True when it is the average of earlier ones, false when it is a guess. */
    isMeasured: z.boolean(),
    /** The most that Iuno allows for one, a second attempt included. */
    maximum: MoneyAmountSchema,
  }),
  /** What a dollar is counted as, because providers charge in dollars. */
  idrPerUsd: MoneyAmountSchema,
  /** The most expensive first. Empty while nothing was asked. */
  byModel: z.array(z.strictObject({
    provider: AiProviderReferenceSchema,
    model: z.string(),
    requests: count,
    /** Without an answer that could be used. */
    failed: count,
    inputTokens: count,
    outputTokens: count,
    cost: MoneyAmountSchema,
  })),
});
export type AiUsage = z.infer<typeof AiUsageSchema>;
