import type { AiProvider } from "@iuno/ai";

import { createAiRuntime, type AiRuntime } from "../ai/runtime.js";

/** The real list of models, all of them fit for use, with other providers behind it. */
export const aiRuntimeWith = (providers: readonly AiProvider[], changes: Partial<AiRuntime> = {}): AiRuntime => ({
  ...createAiRuntime(),
  providers: new Map(providers.map((provider) => [provider.id, provider])),
  evaluationOf: () => ({ status: "passed", judgedOn: "2026-12-24" }),
  ...changes,
});
