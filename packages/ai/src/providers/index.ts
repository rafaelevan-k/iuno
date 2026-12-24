import type { AiConfig } from "../config.js";
import type { AiProviderId } from "../models.js";
import type { AiProvider } from "../provider.js";
import { createOpenAiProvider } from "./openai.js";

const ADAPTERS: Record<AiProviderId, (options: { apiKey: string }) => AiProvider> = { openai: createOpenAiProvider };

/** Null without a key: Iuno then explains everything in its own fixed sentences. */
export const createAiProvider = ({ model, apiKey }: AiConfig): AiProvider | null => apiKey === undefined ? null : ADAPTERS[model.provider]({ apiKey });
