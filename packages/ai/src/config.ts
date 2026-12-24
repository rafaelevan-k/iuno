import { z } from "zod";

import { AI_MODELS, AI_PROVIDERS, compatibleIdOf, DEFAULT_LIMITS, DEFAULT_TIMEOUT_MS, findModel, isLoopback, type AiModel, type BuiltInProviderId } from "./models.js";

/** A server that speaks like OpenAI, such as OpenRouter, DeepSeek, Groq, or Ollama on this computer. */
export type CompatibleServer = Readonly<{ baseUrl: string; apiKey: string; model: AiModel }>;

export type AiConfig = Readonly<{
  /** Every model that this server knows, whether or not it can be asked. */
  models: readonly AiModel[];
  /** In use until the user chooses another. */
  defaultModel: AiModel;
  /** A provider without one takes no part. */
  apiKeys: Readonly<Partial<Record<BuiltInProviderId, string>>>;
  /** Null without an address, or without the key that it needs. */
  compatible: CompatibleServer | null;
  /** What a dollar costs the user, tax included. The budget is in rupiah, the prices are not. */
  idrPerUsd: string;
}>;

/** An unfilled `NAME=` line in .env means the same as no line. */
const optional = <Schema extends z.ZodType>(schema: Schema) => z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

/** The rate was about Rp18,400 in December 2026. This leaves room for 11% VAT and a somewhat weaker rupiah. */
const DEFAULT_IDR_PER_USD = "21000";
const RateSchema = z.string().trim().regex(/^\d{4,6}(\.\d{1,2})?$/, { error: "Must be the price of one US dollar in rupiah, such as 21000", abort: true }).refine((rate) => Number(rate) >= 10_000, "Is too low to keep a budget with");

const ApiKeySchema = optional(z.string().trim().min(8, "Is too short to be a key"));
/** Zero has to be written down, because an empty line says that nobody looked it up. */
const PriceSchema = optional(z.string().trim().regex(/^\d{1,4}(\.\d{1,6})?$/, "Must be US dollars for a million tokens, such as 0.27, or 0 for a model that costs nothing"));

const BaseUrlSchema = z.string().trim().transform((value, context): URL => {
  const url = URL.canParse(value) ? new URL(value) : null;
  // The name of the host becomes part of an ID that goes into addresses and into the database.
  const isSafe = url !== null && (isLoopback(url) ? /^https?:$/.test(url.protocol) : url.protocol === "https:" && /^[a-z0-9][a-z0-9.-]{0,199}$/.test(url.hostname));
  if (isSafe && url.username === "" && url.password === "" && url.search === "" && url.hash === "") return url;
  context.addIssue({ code: "custom", message: "Must be an https address with a name, without a password or a question mark; http is only for this computer" });
  return z.NEVER;
});

/** Local servers ignore the key, but the library that talks to them wants one. */
const NO_KEY = "not-needed";
const CONFIGURABLE = [...Object.keys(AI_PROVIDERS) as BuiltInProviderId[], "compatible"] as const;

/** Reads the environment variables of this package. Its messages never repeat a value. */
export const AiConfigSchema = z.object({
  AI_PROVIDER: optional(z.enum(CONFIGURABLE)),
  AI_MODEL: optional(z.string().trim()),
  AI_IDR_PER_USD: optional(RateSchema),
  OPENAI_API_KEY: ApiKeySchema,
  ANTHROPIC_API_KEY: ApiKeySchema,
  GEMINI_API_KEY: ApiKeySchema,
  AI_COMPATIBLE_BASE_URL: optional(BaseUrlSchema),
  AI_COMPATIBLE_API_KEY: ApiKeySchema,
  AI_COMPATIBLE_MODEL: optional(z.string().trim().regex(/^[\w.:/@-]{1,120}$/, "Must be the ID of a model, such as vendor/model-name")),
  AI_COMPATIBLE_INPUT_PRICE: PriceSchema,
  AI_COMPATIBLE_OUTPUT_PRICE: PriceSchema,
  AI_COMPATIBLE_STRICT_SCHEMA: optional(z.enum(["true", "false"])),
}).transform((environment, context): AiConfig => {
  const fail = (variable: string, message: string) => { context.addIssue({ code: "custom", path: [variable], message }); return z.NEVER; };
  const { AI_COMPATIBLE_BASE_URL: baseUrl, AI_COMPATIBLE_API_KEY: compatibleKey, AI_COMPATIBLE_MODEL: compatibleId, AI_COMPATIBLE_INPUT_PRICE: input, AI_COMPATIBLE_OUTPUT_PRICE: output } = environment;

  let compatibleModel: AiModel | null = null;
  if (baseUrl !== undefined) {
    if (compatibleId === undefined) return fail("AI_COMPATIBLE_MODEL", "Is needed together with AI_COMPATIBLE_BASE_URL");
    compatibleModel = {
      provider: compatibleIdOf(baseUrl),
      id: compatibleId,
      name: compatibleId,
      // Not every such server refuses what it does not know, so nothing is asked for that was not promised.
      capabilities: environment.AI_COMPATIBLE_STRICT_SCHEMA === "true" ? ["strict_schema"] : [],
      // What a server saves with its cache is not known, so it counts as if it saved nothing.
      prices: input === undefined || output === undefined ? null : { currency: "USD", input, cachedInput: input, cacheWrite: input, output, checkedOn: null },
      limits: DEFAULT_LIMITS,
      timeoutMs: DEFAULT_TIMEOUT_MS,
      options: { effort: "medium", store: false },
    };
  }
  const models = compatibleModel === null ? AI_MODELS : [...AI_MODELS, compatibleModel];

  const provider = environment.AI_PROVIDER ?? "openai";
  if (provider === "compatible" && compatibleModel === null) return fail("AI_COMPATIBLE_BASE_URL", "Is needed when AI_PROVIDER is compatible");
  const providerId = provider === "compatible" ? compatibleModel!.provider : provider;
  const defaultModel = findModel(providerId, environment.AI_MODEL ?? (provider === "compatible" ? compatibleModel!.id : AI_PROVIDERS[provider].defaultModel), models);
  if (defaultModel === undefined) return fail("AI_MODEL", `Must be one of: ${models.filter((candidate) => candidate.provider === providerId).map(({ id }) => id).join(", ")}`);

  const apiKey = compatibleKey ?? (baseUrl !== undefined && isLoopback(baseUrl) ? NO_KEY : undefined);
  const keys = { openai: environment.OPENAI_API_KEY, anthropic: environment.ANTHROPIC_API_KEY, google: environment.GEMINI_API_KEY } satisfies Record<BuiltInProviderId, string | undefined>;
  return {
    models,
    defaultModel,
    apiKeys: Object.fromEntries(Object.entries(keys).filter(([, key]) => key !== undefined)),
    compatible: baseUrl === undefined || compatibleModel === null || apiKey === undefined ? null : { baseUrl: baseUrl.href, apiKey, model: compatibleModel },
    idrPerUsd: environment.AI_IDR_PER_USD ?? DEFAULT_IDR_PER_USD,
  };
});
