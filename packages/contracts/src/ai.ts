import { z } from "zod";

import { AiRecipientSchema, MoneyAmountSchema } from "./schemas.js";

export const AiProviderReferenceSchema = z.strictObject({ id: z.string().min(1), name: z.string().min(1) });
export type AiProviderReference = z.infer<typeof AiProviderReferenceSchema>;

/** Why a model cannot be asked by anybody on this server. */
export const AiModelObstacleSchema = z.enum([
  /** The server has no key for its provider. */
  "not_configured",
  /** Nobody wrote down what it costs, so no budget could hold. */
  "no_price",
  /** It did not pass the evaluation with the prompt in use now. */
  "not_evaluated",
]);
export type AiModelObstacle = z.infer<typeof AiModelObstacleSchema>;

/** Why the model in use may not be asked now. */
export const AiObstacleSchema = z.enum([
  ...AiModelObstacleSchema.options,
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
  /** It rests on a pattern in the decisions of the user, which is not sent to anybody. */
  "private_reason",
]);
export type ExplanationFallback = z.infer<typeof ExplanationFallbackSchema>;

const DollarSchema = z.string().regex(/^\d+(\.\d+)?$/);

/** Every model that this server knows. */
export const AiModelListSchema = z.strictObject({
  items: z.array(z.strictObject({
    provider: AiRecipientSchema,
    id: z.string(),
    name: z.string(),
    /** `backup` is only asked when the other one is out of order. */
    use: z.enum(["main", "backup"]).nullable(),
    /** What the server uses for a user who chose nothing. */
    isDefault: z.boolean(),
    /** Null when it can be chosen, once there is a consent for its provider. */
    obstacle: AiModelObstacleSchema.nullable(),
    hasConsent: z.boolean(),
    /** In US dollars for a million tokens. */
    prices: z.strictObject({
      currency: z.literal("USD"),
      input: DollarSchema,
      cachedInput: DollarSchema,
      output: DollarSchema,
      /** When they were compared with the price list of the provider. Null when they were typed in for this server. */
      checkedOn: z.iso.date().nullable(),
    }).nullable(),
    /** About what one recommendation costs in rupiah. Null without a price. */
    typicalCost: MoneyAmountSchema.nullable(),
    evaluation: z.strictObject({
      /** `outdated` was judged with an earlier prompt. */
      status: z.enum(["passed", "failed", "outdated", "none"]),
      judgedOn: z.iso.date().nullable(),
    }),
  })),
});
export type AiModelList = z.infer<typeof AiModelListSchema>;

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
  /** Null while nobody wrote down what the model costs. */
  estimate: z.strictObject({
    /** For one recommendation. */
    typical: MoneyAmountSchema,
    /** True when it is the average of earlier ones, false when it is a guess. */
    isMeasured: z.boolean(),
    /** The most that Iuno allows for one, a second attempt included. */
    maximum: MoneyAmountSchema,
  }).nullable(),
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
