import { describe, expect, it } from "vitest";

import { AiConfigSchema } from "../config.js";
import { AI_PROVIDERS, findModel, type AiModel, type BuiltInProviderId } from "../models.js";
import type { AiErrorCode, AiProvider, AiUsage } from "../provider.js";
import { createFakeProvider, EXAMPLE_OUTPUT, FAKE_USAGE, type FakeAnswer } from "../testing/index.js";
import { createAnthropicProvider } from "./anthropic.js";
import { createCompatibleProvider } from "./compatible.js";
import { createGoogleProvider } from "./google.js";
import { createOpenAiProvider } from "./openai.js";
import { ANTHROPIC_RECORDINGS, ANTHROPIC_USAGE } from "./recordings/anthropic.js";
import { COMPATIBLE_RECORDINGS, COMPATIBLE_USAGE } from "./recordings/compatible.js";
import { GOOGLE_RECORDINGS, GOOGLE_USAGE } from "./recordings/google.js";
import { OPENAI_RECORDINGS, OPENAI_USAGE } from "./recordings/openai.js";
import { replay, type Recording, type Situation } from "./recordings/replay.js";
import { failureOf, KEY, requestFor } from "./recordings/request.js";

type Subject = Readonly<{
  name: string;
  model: AiModel;
  usage: AiUsage;
  /** A provider to which this happens, and how often it was asked. */
  arrange: (situation: Situation | "silence") => Readonly<{ provider: AiProvider; count: () => number }>;
}>;

const FAKE_ANSWERS: Record<Situation | "silence", FakeAnswer> = {
  answered: { output: EXAMPLE_OUTPUT },
  refused: { error: "refused", usage: FAKE_USAGE },
  truncated: { error: "truncated", usage: FAKE_USAGE },
  notJson: { error: "invalid_output", usage: FAKE_USAGE },
  rateLimited: { error: "rate_limited", retryAfterMs: 7_000 },
  quotaExhausted: { error: "quota_exhausted" },
  notAuthorized: { error: "not_authorized" },
  unavailable: { error: "unavailable" },
  invalidRequest: { error: "invalid_request" },
  silence: "silence",
};

const recorded = (recordings: Record<Situation, Recording>, create: (fetch: typeof globalThis.fetch) => AiProvider): Subject["arrange"] => (situation) => {
  const { fetch, sent } = replay(situation === "silence" ? situation : recordings[situation]);
  return { provider: create(fetch), count: () => sent.length };
};
const defaultOf = (provider: BuiltInProviderId) => findModel(provider, AI_PROVIDERS[provider].defaultModel)!;
const server = AiConfigSchema.parse({ AI_COMPATIBLE_BASE_URL: "https://ai.example.com/v1", AI_COMPATIBLE_API_KEY: KEY, AI_COMPATIBLE_MODEL: "vendor/model-1" }).compatible!;

/** Add every new provider here, with recorded answers. */
const SUBJECTS: readonly Subject[] = [
  { name: "the fake", model: defaultOf("openai"), usage: FAKE_USAGE, arrange: (situation) => {
    const provider = createFakeProvider(FAKE_ANSWERS[situation]);
    return { provider, count: () => provider.requests.length };
  } },
  { name: "OpenAI", model: defaultOf("openai"), usage: OPENAI_USAGE, arrange: recorded(OPENAI_RECORDINGS, (fetch) => createOpenAiProvider({ apiKey: KEY, fetch })) },
  { name: "Anthropic", model: defaultOf("anthropic"), usage: ANTHROPIC_USAGE, arrange: recorded(ANTHROPIC_RECORDINGS, (fetch) => createAnthropicProvider({ apiKey: KEY, fetch })) },
  { name: "Google", model: defaultOf("google"), usage: GOOGLE_USAGE, arrange: recorded(GOOGLE_RECORDINGS, (fetch) => createGoogleProvider({ apiKey: KEY, fetch })) },
  { name: "a compatible server", model: server.model, usage: COMPATIBLE_USAGE, arrange: recorded(COMPATIBLE_RECORDINGS, (fetch) => createCompatibleProvider({ ...server, fetch })) },
];

describe.each(SUBJECTS)("$name as a provider", ({ model, usage, arrange }) => {
  const request = requestFor(model);

  it("is the one that its model belongs to", () => {
    expect(arrange("answered").provider.id).toBe(model.provider);
  });

  it("gives the answer, what it cost, and who gave it", async () => {
    const { provider, count } = arrange("answered");
    const answer = await provider.generate(request);
    expect(answer).toEqual({ output: EXAMPLE_OUTPUT, usage, model: expect.stringContaining(model.id), requestId: expect.stringMatching(/.+/) });
    expect(count()).toBe(1);
  });

  it.each<[Situation, AiErrorCode, { isPaid: boolean; retryAfterMs?: number }]>([
    ["refused", "refused", { isPaid: true }],
    ["truncated", "truncated", { isPaid: true }],
    ["notJson", "invalid_output", { isPaid: true }],
    ["rateLimited", "rate_limited", { isPaid: false, retryAfterMs: 7_000 }],
    ["quotaExhausted", "quota_exhausted", { isPaid: false }],
    ["notAuthorized", "not_authorized", { isPaid: false }],
    ["unavailable", "unavailable", { isPaid: false }],
    ["invalidRequest", "invalid_request", { isPaid: false }],
  ])("fails once, in the same words as every other: %s", async (situation, code, { isPaid, retryAfterMs = null }) => {
    const { provider, count } = arrange(situation);
    const failure = await failureOf(provider.generate(request));
    expect(failure).toMatchObject({ code, usage: isPaid ? usage : null, retryAfterMs });
    // Neither the key, nor what was sent, nor what came back.
    expect(`${failure.message} ${failure.stack} ${JSON.stringify(failure)}`).not.toContain("RAHASIA");
    expect(failure.cause).toBeUndefined();
    expect(count()).toBe(1);
  });

  it.each([
    ["on its own", {}],
    ["with a caller who could still stop it", { signal: new AbortController().signal }],
  ])("gives up when the time is over, %s", async (_who, changes) => {
    const { provider, count } = arrange("silence");
    expect(await failureOf(provider.generate({ ...request, model: { ...model, timeoutMs: 40 }, ...changes }))).toMatchObject({ code: "timeout", usage: null });
    expect(count()).toBe(1);
  });

  it("stops when the caller does", async () => {
    const { provider } = arrange("silence");
    const controller = new AbortController();
    const answer = failureOf(provider.generate({ ...request, signal: controller.signal }));
    controller.abort();
    expect(await answer).toMatchObject({ code: "cancelled", usage: null });
  });

  it("asks nothing when the caller stopped before it began", async () => {
    const { provider, count } = arrange("answered");
    expect(await failureOf(provider.generate({ ...request, signal: AbortSignal.abort() }))).toMatchObject({ code: "cancelled" });
    expect(count()).toBe(0);
  });
});
