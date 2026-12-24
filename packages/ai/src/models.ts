/** What a model can do besides writing text. */
export type AiCapability =
  /** Its answer always has the shape of the schema that it was given. */
  | "strict_schema"
  /** `options.effort` says how much it thinks first. */
  | "reasoning_effort";

export type AiProviderId = keyof typeof AI_PROVIDERS;

export type AiModel = Readonly<{
  provider: AiProviderId;
  id: string;
  name: string;
  capabilities: readonly AiCapability[];
  /** For a million tokens, as decimals. Without prices a model cannot be used: no budget could hold. */
  prices: Readonly<{
    currency: "USD";
    input: string;
    /** Input that was read from the cache, and input that was put there. */
    cachedInput: string;
    cacheWrite: string;
    output: string;
    /** When they were last compared with the price list of the provider. */
    checkedOn: string;
  }>;
  /** What Iuno allows for one request, which is far below what the model can take. */
  limits: Readonly<{ inputTokens: number; outputTokens: number }>;
  timeoutMs: number;
  options: Readonly<{
    effort: string;
    /** Whether the provider may keep the answer so that it can be asked for again. */
    store: boolean;
  }>;
}>;

/** Who can receive data. The IDs are stored with every consent, so they never change. */
export const AI_PROVIDERS = {
  openai: { name: "OpenAI", defaultModel: "gpt-5.6-sol" },
} as const;

/** Thinking counts as output, so this leaves room for both. */
const LIMITS = { inputTokens: 32_000, outputTokens: 10_000 };
const TIMEOUT_MS = 45_000;

/**
 * Every model that can be chosen. The prices hold for up to 272,000 input
 * tokens; above that they are higher.
 */
export const AI_MODELS: readonly AiModel[] = [
  {
    provider: "openai",
    id: "gpt-5.6-sol",
    name: "GPT-5.6 Sol",
    capabilities: ["strict_schema", "reasoning_effort"],
    prices: { currency: "USD", input: "5", cachedInput: "0.5", cacheWrite: "6.25", output: "30", checkedOn: "2026-12-24" },
    limits: LIMITS,
    timeoutMs: TIMEOUT_MS,
    options: { effort: "medium", store: false },
  },
  {
    provider: "openai",
    id: "gpt-6.2-sol",
    name: "GPT-6.2 Sol",
    capabilities: ["strict_schema", "reasoning_effort"],
    prices: { currency: "USD", input: "2", cachedInput: "0.1", cacheWrite: "2.5", output: "10", checkedOn: "2026-12-24" },
    limits: LIMITS,
    timeoutMs: TIMEOUT_MS,
    options: { effort: "medium", store: false },
  },
];

export const findModel = (provider: AiProviderId, id: string) => AI_MODELS.find((model) => model.provider === provider && model.id === id);
