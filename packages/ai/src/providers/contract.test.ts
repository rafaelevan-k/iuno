import { describe, expect, it } from "vitest";

import { AI_MODELS, type AiModel } from "../models.js";
import { AiError, type AiErrorCode, type AiProvider, type AiRequest, type AiUsage } from "../provider.js";
import { createFakeProvider, EXAMPLE_OUTPUT, FAKE_USAGE, type FakeAnswer } from "../testing/index.js";
import { createOpenAiProvider } from "./openai.js";
import { OPENAI_USAGE, replay, type OpenAiRecording } from "./recordings/openai.js";

/** What can happen to a request at any provider. */
type Situation = "answered" | "refused" | "truncated" | "notJson" | "rateLimited" | "quotaExhausted" | "notAuthorized" | "unavailable" | "invalidRequest" | "silence";

type Subject = Readonly<{
  name: string;
  usage: AiUsage;
  /** A provider to which this happens, and how often it was asked. */
  arrange: (situation: Situation) => Readonly<{ provider: AiProvider; count: () => number }>;
}>;

const FAKE_ANSWERS: Record<Situation, FakeAnswer> = {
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
const KEY = "test-key-RAHASIA";

/** Add every new provider here, with recorded answers. */
const SUBJECTS: readonly Subject[] = [
  { name: "the fake", usage: FAKE_USAGE, arrange: (situation) => {
    const provider = createFakeProvider(FAKE_ANSWERS[situation]);
    return { provider, count: () => provider.requests.length };
  } },
  { name: "OpenAI", usage: OPENAI_USAGE, arrange: (situation) => {
    const { fetch, sent } = replay(situation);
    return { provider: createOpenAiProvider({ apiKey: KEY, fetch }), count: () => sent.length };
  } },
];

const model = AI_MODELS[0]!;
const request: AiRequest = {
  model, instructions: "Jelaskan data ini.", input: "<data>RAHASIA</data>", user: "0".repeat(64),
  output: { name: "example", schema: { type: "object", properties: {}, required: [], additionalProperties: false } },
};
const quick: AiModel = { ...model, timeoutMs: 40 };
const failureOf = async (promise: Promise<unknown>): Promise<AiError> => {
  const failure = await promise.then(() => null, (error: unknown) => error);
  expect(failure).toBeInstanceOf(AiError);
  return failure as AiError;
};

describe.each(SUBJECTS)("$name as a provider", ({ usage, arrange }) => {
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
    expect(await failureOf(provider.generate({ ...request, model: quick, ...changes }))).toMatchObject({ code: "timeout", usage: null });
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

describe("the request to OpenAI", () => {
  async function send(changes: Partial<AiRequest> = {}) {
    const { fetch, sent } = replay("answered");
    await createOpenAiProvider({ apiKey: KEY, fetch }).generate({ ...request, ...changes });
    return sent[0]!;
  }

  it("asks for the exact schema, keeps nothing there, and names nobody", async () => {
    const { url, headers, body } = await send();
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(body).toEqual({
      model: "gpt-5.6-sol",
      instructions: request.instructions,
      input: [{ role: "user", content: [{ type: "input_text", text: request.input }] }],
      prompt_cache_options: { mode: "explicit" },
      text: { format: { type: "json_schema", name: "example", strict: true, schema: request.output.schema } },
      reasoning: { effort: "medium" },
      max_output_tokens: 10_000,
      store: false,
      safety_identifier: request.user,
    });
  });

  it("does not ask a model to think that cannot", async () => {
    expect((await send({ model: { ...model, capabilities: ["strict_schema"] } })).body).not.toHaveProperty("reasoning");
  });

  it("goes to OpenAI whatever the environment says", async () => {
    process.env["OPENAI_BASE_URL"] = "https://example.com/v1";
    process.env["OPENAI_ORG_ID"] = "org-other";
    try {
      const { url, headers } = await send();
      expect(url).toMatch(/^https:\/\/api\.openai\.com\//);
      expect(headers.has("openai-organization")).toBe(false);
    } finally {
      delete process.env["OPENAI_BASE_URL"];
      delete process.env["OPENAI_ORG_ID"];
    }
  });
});

describe("the answers of OpenAI", () => {
  const ask = (name: OpenAiRecording) => createOpenAiProvider({ apiKey: KEY, fetch: replay(name).fetch }).generate(request);

  it.each<OpenAiRecording>(["commented", "inParts"])("reads only the final answer, and all of it: %s", async (name) => {
    expect((await ask(name)).output).toEqual(EXAMPLE_OUTPUT);
  });

  it.each<[OpenAiRecording, AiErrorCode, string | null]>([
    ["filtered", "refused", "content_filter"],
    ["failed", "unavailable", "server_error"],
    ["blocked", "refused", "invalid_prompt"],
    ["stillRunning", "unavailable", "in_progress"],
    ["regionBlocked", "not_authorized", "403 unsupported_country_region_territory"],
    ["modelGone", "invalid_request", "404 model_not_found"],
    ["spendLimit", "quota_exhausted", "429 project_spend_limit_exceeded"],
    // A code that is not a code is left out.
    ["oddCode", "invalid_request", "400"],
  ])("explains %s for the log", async (name, code, detail) => {
    const failure = await failureOf(ask(name));
    expect(failure.message).toBe(`The AI request failed: ${code} (${detail})`);
    expect(failure.message).not.toContain("RAHASIA");
  });

  it("calls a broken connection what it is", async () => {
    const provider = createOpenAiProvider({ apiKey: KEY, fetch: () => Promise.reject(new TypeError("fetch failed: RAHASIA")) });
    const failure = await failureOf(provider.generate(request));
    expect(failure).toMatchObject({ code: "unavailable", usage: null });
    expect(failure.message).not.toContain("RAHASIA");
  });

  it("does not repeat an answer that it cannot read", async () => {
    const fetch = () => Promise.resolve(new Response("RAHASIA", { status: 200, headers: { "content-type": "application/json" } }));
    const failure = await failureOf(createOpenAiProvider({ apiKey: KEY, fetch }).generate(request));
    expect(failure).toMatchObject({ code: "unavailable", usage: null });
    expect(failure.message).not.toContain("RAHASIA");
  });

  it.each([
    ["retry-after-ms", "1500", 1_500],
    ["retry-after", "0.5", 500],
    ["retry-after", "nanti", null],
  ])("reads how long to wait from %s: %s", async (name, value, retryAfterMs) => {
    const fetch = () => Promise.resolve(new Response(JSON.stringify({ error: { code: "slow_down" } }), { status: 429, headers: { "content-type": "application/json", [name]: value } }));
    expect(await failureOf(createOpenAiProvider({ apiKey: KEY, fetch }).generate(request))).toMatchObject({ code: "rate_limited", retryAfterMs });
  });

  it("reads a date to wait for", async () => {
    const fetch = () => Promise.resolve(new Response("{}", { status: 429, headers: { "retry-after": new Date(Date.now() + 60_000).toUTCString() } }));
    const { retryAfterMs } = await failureOf(createOpenAiProvider({ apiKey: KEY, fetch }).generate(request));
    expect(retryAfterMs).toBeGreaterThan(50_000);
    expect(retryAfterMs).toBeLessThanOrEqual(60_000);
  });
});
