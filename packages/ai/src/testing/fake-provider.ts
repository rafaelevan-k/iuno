import type { AiProviderId } from "../models.js";
import { AiError, withDeadline, type AiErrorCode, type AiProvider, type AiRequest, type AiUsage } from "../provider.js";

export type FakeAnswer =
  | { output: unknown; usage?: AiUsage }
  | { error: AiErrorCode; usage?: AiUsage; retryAfterMs?: number }
  /** Never answers, so only the caller or the clock ends it. */
  | "silence";

export const FAKE_USAGE: AiUsage = { inputTokens: 1_200, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 800, reasoningTokens: 300 };

export type FakeProvider = AiProvider & Readonly<{ requests: readonly AiRequest[] }>;

/** Answers what a test tells it to, without a key and without leaving the computer. */
export function createFakeProvider(answer: FakeAnswer | ((request: AiRequest, count: number) => FakeAnswer), id: AiProviderId = "openai"): FakeProvider {
  const requests: AiRequest[] = [];
  return {
    id,
    requests,
    generate: (request) => withDeadline(request, async (signal) => {
      requests.push(request);
      const given = typeof answer === "function" ? answer(request, requests.length) : answer;
      if (given === "silence") return new Promise<never>((_resolve, reject) => { signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true }); });
      if ("error" in given) throw new AiError(given.error, given);
      return { output: structuredClone(given.output), usage: given.usage ?? FAKE_USAGE, model: request.model.id, requestId: `fake-${requests.length}` };
    }),
  };
}
