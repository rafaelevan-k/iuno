import type { AiConfig } from "../config.js";
import type { AiProviderId, BuiltInProviderId } from "../models.js";
import type { AiProvider } from "../provider.js";
import { createAnthropicProvider } from "./anthropic.js";
import { createCompatibleProvider } from "./compatible.js";
import { createGoogleProvider } from "./google.js";
import { createOpenAiProvider } from "./openai.js";

const ADAPTERS: Record<BuiltInProviderId, (options: { apiKey: string }) => AiProvider> = {
  openai: createOpenAiProvider,
  anthropic: createAnthropicProvider,
  google: createGoogleProvider,
};

/** Only the ones with a key. Without any, Iuno explains everything in its own fixed sentences. */
export function createAiProviders({ apiKeys, compatible }: Pick<AiConfig, "apiKeys" | "compatible">): ReadonlyMap<AiProviderId, AiProvider> {
  const providers = [
    ...Object.entries(apiKeys).map(([id, apiKey]) => ADAPTERS[id as BuiltInProviderId]({ apiKey })),
    ...(compatible === null ? [] : [createCompatibleProvider(compatible)]),
  ];
  return new Map(providers.map((provider) => [provider.id, provider]));
}
