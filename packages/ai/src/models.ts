/** What a model can do besides writing text. */
export type AiCapability =
  /** Its answer always has the shape of the schema that it was given. */
  | "strict_schema"
  /** `options.effort` says how much it thinks first. */
  | "reasoning_effort";

export type BuiltInProviderId = keyof typeof AI_PROVIDERS;
/**
 * A server that speaks like OpenAI is named after its address, because every
 * address is somebody else who receives the data and needs a consent of its own.
 */
export type CompatibleProviderId = `compatible:${string}`;
export type AiProviderId = BuiltInProviderId | CompatibleProviderId;

/** For a million tokens, as decimals. */
export type AiPrices = Readonly<{
  currency: "USD";
  input: string;
  /** Input that was read from the cache, and input that was put there. */
  cachedInput: string;
  cacheWrite: string;
  output: string;
  /** When they were last compared with the price list of the provider. Null when the user wrote them down. */
  checkedOn: string | null;
}>;

export type AiModel = Readonly<{
  provider: AiProviderId;
  id: string;
  name: string;
  capabilities: readonly AiCapability[];
  /** Null while nobody filled them in. Such a model cannot be used: no budget could hold. */
  prices: AiPrices | null;
  /** What Iuno allows for one request, which is far below what the model can take. */
  limits: Readonly<{ inputTokens: number; outputTokens: number }>;
  timeoutMs: number;
  options: Readonly<{
    effort: string;
    /** Whether the provider may keep the answer so that it can be asked for again. */
    store: boolean;
  }>;
}>;

export type PricedModel = AiModel & Readonly<{ prices: AiPrices }>;
export const hasPrices = (model: AiModel): model is PricedModel => model.prices !== null;

type Provider = Readonly<{
  name: string;
  defaultModel: string;
  /** What somebody should know before data goes there, besides what holds for every provider. */
  notice: string | null;
}>;

/** Who can receive data. The IDs are stored with every consent, so they never change. */
export const AI_PROVIDERS = {
  openai: { name: "OpenAI", defaultModel: "gpt-5.6-sol", notice: null },
  anthropic: { name: "Anthropic", defaultModel: "claude-opus-5-6", notice: null },
  google: {
    name: "Google Gemini",
    defaultModel: "gemini-helium",
    // https://ai.google.dev/gemini-api/terms#unpaid-services
    notice: "Kalau API key-nya memakai paket gratis, Google boleh memakai isi permintaan untuk mengembangkan produknya, dan peninjau manusia bisa membacanya. Pakai key dari proyek dengan penagihan aktif supaya itu tidak terjadi.",
  },
} as const satisfies Record<string, Provider>;

/** Thinking counts as output, so this leaves room for both. */
export const DEFAULT_LIMITS = { inputTokens: 32_000, outputTokens: 10_000 };
export const DEFAULT_TIMEOUT_MS = 45_000;

const CHECKED_ON = "2026-12-24";
const priced = (input: string, cachedInput: string, cacheWrite: string, output: string): AiPrices =>
  ({ currency: "USD", input, cachedInput, cacheWrite, output, checkedOn: CHECKED_ON });

const builtIn = (provider: BuiltInProviderId, id: string, name: string, prices: AiPrices): PricedModel => ({
  provider, id, name, prices,
  capabilities: ["strict_schema", "reasoning_effort"],
  limits: DEFAULT_LIMITS,
  timeoutMs: DEFAULT_TIMEOUT_MS,
  options: { effort: "medium", store: false },
});

/**
 * Every model that can be chosen, besides the one of a compatible server. Some
 * prices go up for long requests, but not before 100,000 input tokens. Google
 * charges for what it puts in its cache from 12 January 2027 on; that is the
 * price here.
 */
export const AI_MODELS: readonly PricedModel[] = [
  // https://developers.openai.com/api/docs/pricing
  builtIn("openai", "gpt-5.6-sol", "GPT-5.6 Sol", priced("5", "0.5", "6.25", "30")),
  builtIn("openai", "gpt-6.2-sol", "GPT-6.2 Sol", priced("2", "0.1", "2.5", "10")),
  // https://platform.claude.com/docs/en/about-claude/pricing
  builtIn("anthropic", "claude-opus-5-6", "Claude Opus 5.6", priced("4", "0.2", "5", "20")),
  builtIn("anthropic", "claude-sonnet-5-6", "Claude Sonnet 5.6", priced("2", "0.1", "2.5", "10")),
  builtIn("anthropic", "claude-haiku-5-5", "Claude Haiku 5.5", priced("0.1", "0.01", "0.125", "0.5")),
  // https://ai.google.dev/gemini-api/docs/pricing
  builtIn("google", "gemini-helium", "Gemini Helium", priced("1.5", "0.075", "1.875", "7.5")),
  builtIn("google", "gemini-4-neon", "Gemini Neon", priced("3", "0.15", "3.75", "15")),
  builtIn("google", "gemini-4-carbon", "Gemini Carbon", priced("4", "0.2", "5", "20")),
];

export function findModel(provider: string, id: string): PricedModel | undefined;
export function findModel(provider: string, id: string, models: readonly AiModel[]): AiModel | undefined;
export function findModel(provider: string, id: string, models: readonly AiModel[] = AI_MODELS): AiModel | undefined {
  return models.find((model) => model.provider === provider && model.id === id);
}

const COMPATIBLE = "compatible:";
const THIS_COMPUTER = "localhost";
/** Every way to write that a server runs on the same computer. */
const LOOPBACK: ReadonlySet<string> = new Set([THIS_COMPUTER, "127.0.0.1", "[::1]"]);
export const isLoopback = ({ hostname }: URL) => LOOPBACK.has(hostname);
export const compatibleIdOf = (url: URL): CompatibleProviderId => `${COMPATIBLE}${isLoopback(url) ? THIS_COMPUTER : url.hostname}`;

/** What to call somebody who receives data, also when no server here knows them any more. */
export function describeAiProvider(id: string): Readonly<{ id: string; name: string; notice: string | null }> {
  const known = Object.entries<Provider>(AI_PROVIDERS).find(([known]) => known === id)?.[1];
  if (known !== undefined) return { id, name: known.name, notice: known.notice };
  if (!id.startsWith(COMPATIBLE)) return { id, name: id, notice: null };
  const host = id.slice(COMPATIBLE.length);
  return host === THIS_COMPUTER
    ? { id, name: "Model di komputer ini", notice: null }
    : { id, name: host, notice: `Server ini diatur sendiri di ${host}. Iuno tidak tahu apa yang dilakukannya dengan data yang diterima, jadi baca kebijakan privasinya dulu.` };
}
