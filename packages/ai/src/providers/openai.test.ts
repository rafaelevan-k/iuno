import { describe, expect, it } from "vitest";

import { findModel } from "../models.js";
import type { AiErrorCode, AiRequest } from "../provider.js";
import { EXAMPLE_OUTPUT } from "../testing/index.js";
import { createOpenAiProvider } from "./openai.js";
import { OPENAI_RECORDINGS } from "./recordings/openai.js";
import { replay } from "./recordings/replay.js";
import { failureOf, KEY, requestFor } from "./recordings/request.js";

type OpenAiRecording = keyof typeof OPENAI_RECORDINGS;

const model = findModel("openai", "gpt-5.6-sol")!;
const request = requestFor(model);

describe("the request to OpenAI", () => {
  async function send(changes: Partial<AiRequest> = {}) {
    const { fetch, sent } = replay(OPENAI_RECORDINGS.answered);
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
  const ask = (name: OpenAiRecording) => createOpenAiProvider({ apiKey: KEY, fetch: replay(OPENAI_RECORDINGS[name]).fetch }).generate(request);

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
