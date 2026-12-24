import { describe, expect, it } from "vitest";

import { AiConfigSchema } from "../config.js";
import type { AiErrorCode } from "../provider.js";
import { EXAMPLE_OUTPUT } from "../testing/index.js";
import { createCompatibleProvider } from "./compatible.js";
import { COMPATIBLE_RECORDINGS } from "./recordings/compatible.js";
import { replay } from "./recordings/replay.js";
import { failureOf, KEY, requestFor } from "./recordings/request.js";

const serverAt = (url: string, changes: Record<string, string> = {}) =>
  AiConfigSchema.parse({ AI_COMPATIBLE_BASE_URL: url, AI_COMPATIBLE_API_KEY: KEY, AI_COMPATIBLE_MODEL: "vendor/model-1", ...changes }).compatible!;
const server = serverAt("https://ai.example.com/v1");
const request = requestFor(server.model);
const ask = (name: keyof typeof COMPATIBLE_RECORDINGS) => createCompatibleProvider({ ...server, fetch: replay(COMPATIBLE_RECORDINGS[name]).fetch }).generate(request);

/** What all of them can enforce, if they can enforce anything. */
const SCHEMA = {
  type: "object",
  properties: { facts: { type: "array", description: "minItems: 1, maxItems: 12", items: { type: "string", description: 'pattern: "^f[1-9]$"' } }, pattern: { type: "string", enum: ["a", "b"] } },
  required: ["facts", "pattern"],
  additionalProperties: false,
};

describe("the request to a compatible server", () => {
  async function send(to = server) {
    const { fetch, sent } = replay(COMPATIBLE_RECORDINGS.answered);
    await createCompatibleProvider({ ...to, fetch }).generate(requestFor(to.model));
    return sent[0]!;
  }

  it("shows the schema to a model that is not held to it", async () => {
    const { url, headers, body, redirect } = await send();
    expect(url).toBe("https://ai.example.com/v1/chat/completions");
    expect(headers.get("authorization")).toBe(`Bearer ${KEY}`);
    // The user agreed to this server, not to the next one.
    expect(redirect).toBe("error");
    expect(body).toEqual({
      model: "vendor/model-1",
      messages: [{ role: "system", content: expect.any(String) }, { role: "user", content: request.input }],
      response_format: { type: "json_object" },
      max_tokens: 10_000,
    });
    const [{ content }] = body["messages"] as [{ content: string }];
    expect(content.startsWith(request.instructions)).toBe(true);
    // DeepSeek refuses this mode without the word.
    expect(content).toContain("JSON");
    expect(JSON.parse(content.split("\n").at(-1)!)).toEqual(SCHEMA);
  });

  it("holds a model to the schema that can be held to it", async () => {
    const { body } = await send(serverAt("https://ai.example.com/v1", { AI_COMPATIBLE_STRICT_SCHEMA: "true" }));
    expect(body).toMatchObject({
      messages: [{ role: "system", content: request.instructions }, { role: "user" }],
      response_format: { type: "json_schema", json_schema: { name: "example", strict: true, schema: SCHEMA } },
    });
  });

  it("keeps OpenRouter from passing it on to somebody who stores it", async () => {
    expect((await send(serverAt("https://openrouter.ai/api/v1"))).body).toMatchObject({ provider: { data_collection: "deny", require_parameters: true } });
  });

  it("goes to that server whatever the environment says", async () => {
    process.env["OPENAI_BASE_URL"] = "https://example.com/v1";
    process.env["OPENAI_ORG_ID"] = "org-other";
    try {
      const { url, headers } = await send();
      expect(url).toMatch(/^https:\/\/ai\.example\.com\//);
      expect(headers.has("openai-organization")).toBe(false);
    } finally {
      delete process.env["OPENAI_BASE_URL"];
      delete process.env["OPENAI_ORG_ID"];
    }
  });
});

describe("the answers of a compatible server", () => {
  it("takes the JSON out of its wrapping", async () => {
    expect((await ask("fenced")).output).toEqual(EXAMPLE_OUTPUT);
  });

  it("can do without the details", async () => {
    expect(await ask("sparse")).toMatchObject({ output: EXAMPLE_OUTPUT, model: "vendor/model-1", requestId: "unknown", usage: { inputTokens: 3_120, cachedInputTokens: 0, reasoningTokens: 0 } });
  });

  it.each<[keyof typeof COMPATIBLE_RECORDINGS, AiErrorCode, string | null]>([
    ["blank", "invalid_output", "not_json"],
    ["declined", "refused", null],
    ["failedLater", "unavailable", "502"],
    ["failedMidway", "rate_limited", "429"],
    ["uncounted", "unavailable", "no_usage"],
    ["noCompletion", "unavailable", "no_usage"],
    ["noQuota", "quota_exhausted", "429 insufficient_quota"],
    ["tooSlow", "unavailable", "408"],
    ["forbidden", "not_authorized", "403"],
  ])("explains %s for the log", async (name, code, detail) => {
    const failure = await failureOf(ask(name));
    expect(failure).toMatchObject({ code, detail });
    expect(failure.message).not.toContain("RAHASIA");
  });

  it("calls a server that is not running what it is", async () => {
    const failure = await failureOf(createCompatibleProvider({ ...server, fetch: () => Promise.reject(new TypeError("fetch failed: RAHASIA")) }).generate(request));
    expect(failure).toMatchObject({ code: "unavailable", usage: null });
    expect(failure.message).not.toContain("RAHASIA");
  });
});
