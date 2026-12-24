import { z } from "zod";

import { AI_MODELS, AI_PROVIDERS, findModel, type AiModel, type AiProviderId } from "./models.js";

export type AiConfig = Readonly<{
  /** The model in use, with its provider. */
  model: AiModel;
  /** Of that provider. Without one, no AI takes part. */
  apiKey?: string;
  /** What a dollar costs the user, tax included. The budget is in rupiah, the prices are not. */
  idrPerUsd: string;
}>;

/** An unfilled `NAME=` line in .env means the same as no line. */
const optional = <Schema extends z.ZodType>(schema: Schema) => z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

/** The rate was about Rp18,400 in December 2026. This leaves room for 11% VAT and a somewhat weaker rupiah. */
const DEFAULT_IDR_PER_USD = "21000";
const RateSchema = z.string().trim().regex(/^\d{4,6}(\.\d{1,2})?$/, { error: "Must be the price of one US dollar in rupiah, such as 21000", abort: true }).refine((rate) => Number(rate) >= 10_000, "Is too low to keep a budget with");

const ApiKeySchema = optional(z.string().trim().min(8, "Is too short to be a key"));

/** Reads the environment variables of this package. Its messages never repeat a value. */
export const AiConfigSchema = z.object({
  AI_PROVIDER: optional(z.enum(Object.keys(AI_PROVIDERS) as [AiProviderId, ...AiProviderId[]])),
  AI_MODEL: optional(z.string()),
  AI_IDR_PER_USD: optional(RateSchema),
  OPENAI_API_KEY: ApiKeySchema,
}).transform((environment, context): AiConfig => {
  const provider = environment.AI_PROVIDER ?? "openai";
  const model = findModel(provider, environment.AI_MODEL ?? AI_PROVIDERS[provider].defaultModel);
  if (model === undefined) {
    const known = AI_MODELS.filter((candidate) => candidate.provider === provider).map(({ id }) => id);
    context.addIssue({ code: "custom", path: ["AI_MODEL"], message: `Must be one of: ${known.join(", ")}` });
    return z.NEVER;
  }
  const apiKey = { openai: environment.OPENAI_API_KEY }[provider];
  return { model, idrPerUsd: environment.AI_IDR_PER_USD ?? DEFAULT_IDR_PER_USD, ...(apiKey === undefined ? {} : { apiKey }) };
});
