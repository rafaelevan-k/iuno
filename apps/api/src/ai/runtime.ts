import { AI_PROVIDERS, AiConfigSchema, createAiProvider, type AiConfig, type AiModel, type AiProvider } from "@iuno/ai";
import type { AiProviderReference } from "@iuno/contracts";

/** The model that this server uses, and who runs it. */
export type AiRuntime = Readonly<{
  /** Null without a key; then no model is ever asked. */
  provider: AiProvider | null;
  model: AiModel;
  /** What a dollar costs the user, in rupiah. */
  idrPerUsd: string;
}>;

export const createAiRuntime = (config: AiConfig = AiConfigSchema.parse({})): AiRuntime =>
  ({ provider: createAiProvider(config), model: config.model, idrPerUsd: config.idrPerUsd });

/** Also names a provider that was used before and is no longer known. */
export const describeProvider = (id: string): AiProviderReference =>
  ({ id, name: Object.entries(AI_PROVIDERS).find(([known]) => known === id)?.[1].name ?? id });
