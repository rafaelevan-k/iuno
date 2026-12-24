import { z } from "zod";

import { AI_MODELS, AI_PROVIDERS, findModel, type AiModel, type AiProviderId } from "./models.js";

export type AiConfig = Readonly<{
  /** The model in use, with its provider. */
  model: AiModel;
  /** Of that provider. Without one, no AI takes part. */
  apiKey?: string;
}>;

/** An unfilled `NAME=` line in .env means the same as no line. */
const optional = <Schema extends z.ZodType>(schema: Schema) => z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

const ApiKeySchema = optional(z.string().trim().min(8, "Is too short to be a key"));

/** Reads the environment variables of this package. Its messages never repeat a value. */
export const AiConfigSchema = z.object({
  AI_PROVIDER: optional(z.enum(Object.keys(AI_PROVIDERS) as [AiProviderId, ...AiProviderId[]])),
  AI_MODEL: optional(z.string()),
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
  return { model, ...(apiKey === undefined ? {} : { apiKey }) };
});
