import { describe, expect, it } from "vitest";

import { findModel } from "../models.js";
import type { AiErrorCode, AiRequest } from "../provider.js";
import { createAnthropicProvider } from "./anthropic.js";
import { ANTHROPIC_RECORDINGS } from "./recordings/anthropic.js";
import { replay } from "./recordings/replay.js";
import { failureOf, KEY, requestFor } from "./recordings/request.js";

const model = findModel("anthropic", "claude-opus-5-6")!;
const request = requestFor(model);

describe("the request to Anthropic", () => {
  async function send(changes: Partial<AiRequest> = {}) {
    const { fetch, sent } = replay(ANTHROPIC_RECORDINGS.answered);
    await createAnthropicProvider({ apiKey: KEY, fetch }).generate({ ...request, ...changes });
    return sent[0]!;
  }

  it("asks for the schema as far as it can be enforced, and names nobody", async () => {
    const { url, headers, body } = await send();
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(body).toEqual({
      model: "claude-opus-5-6",
      system: request.instructions,
      messages: [{ role: "user", content: request.input }],
      output_config: {
        effort: "medium",
        format: { type: "json_schema", schema: {
          type: "object",
          properties: { facts: { type: "array", minItems: 1, description: "maxItems: 12", items: { type: "string", pattern: "^f[1-9]$" } }, pattern: { type: "string", enum: ["a", "b"] } },
          required: ["facts", "pattern"],
          additionalProperties: false,
        } },
      },
      max_tokens: 10_000,
      metadata: { user_id: request.user },
    });
  });

  it("does not ask for more items than one, which would be refused", async () => {
    const { body } = await send({ output: { name: "example", schema: { type: "array", minItems: 2, items: { type: "string" } } } });
    expect(body).toMatchObject({ output_config: { format: { schema: { type: "array", description: "minItems: 2", items: { type: "string" } } } } });
    expect(JSON.stringify(body)).not.toContain('"minItems"');
  });

  it("goes to Anthropic with this key, whatever the environment says", async () => {
    process.env["ANTHROPIC_BASE_URL"] = "https://example.com";
    process.env["ANTHROPIC_AUTH_TOKEN"] = "another-token";
    try {
      const { url, headers } = await send();
      expect(url).toMatch(/^https:\/\/api\.anthropic\.com\//);
      expect(headers.get("authorization")).toBe(`Bearer ${KEY}`);
    } finally {
      delete process.env["ANTHROPIC_BASE_URL"];
      delete process.env["ANTHROPIC_AUTH_TOKEN"];
    }
  });
});

describe("the answers of Anthropic", () => {
  it.each<[keyof typeof ANTHROPIC_RECORDINGS, AiErrorCode, string | null]>([
    ["unfitting", "invalid_output", "schema_enforcement_failed"],
    ["tooLong", "truncated", "model_context_window_exceeded"],
    ["paused", "unavailable", "pause_turn"],
    ["noMessage", "unavailable", null],
    ["spendLimit", "quota_exhausted", "429 enforced_spend_limit_reached"],
    ["notAllowed", "not_authorized", "403 permission_error"],
    ["modelGone", "invalid_request", "404 not_found_error"],
  ])("explains %s for the log", async (name, code, detail) => {
    const failure = await failureOf(createAnthropicProvider({ apiKey: KEY, fetch: replay(ANTHROPIC_RECORDINGS[name]).fetch }).generate(request));
    expect(failure).toMatchObject({ code, detail });
    expect(failure.message).not.toContain("RAHASIA");
  });

  it("calls a broken connection what it is", async () => {
    const provider = createAnthropicProvider({ apiKey: KEY, fetch: () => Promise.reject(new TypeError("fetch failed: RAHASIA")) });
    const failure = await failureOf(provider.generate(request));
    expect(failure).toMatchObject({ code: "unavailable", usage: null });
    expect(failure.message).not.toContain("RAHASIA");
  });
});
