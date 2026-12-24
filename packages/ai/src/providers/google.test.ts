import { describe, expect, it } from "vitest";

import { findModel } from "../models.js";
import type { AiErrorCode, AiRequest } from "../provider.js";
import { EXAMPLE_OUTPUT } from "../testing/index.js";
import { createGoogleProvider } from "./google.js";
import { GOOGLE_RECORDINGS } from "./recordings/google.js";
import { replay } from "./recordings/replay.js";
import { failureOf, KEY, requestFor } from "./recordings/request.js";

const model = findModel("google", "gemini-helium")!;
const request = requestFor(model);
const ask = (name: keyof typeof GOOGLE_RECORDINGS) => createGoogleProvider({ apiKey: KEY, fetch: replay(GOOGLE_RECORDINGS[name]).fetch }).generate(request);

describe("the request to Google", () => {
  async function send(changes: Partial<AiRequest> = {}) {
    const { fetch, sent } = replay(GOOGLE_RECORDINGS.answered);
    await createGoogleProvider({ apiKey: KEY, fetch }).generate({ ...request, ...changes });
    return sent[0]!;
  }

  it("has Google keep nothing, and has the key where no log finds it", async () => {
    const { url, headers, body, redirect } = await send();
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/interactions");
    expect(headers.get("x-goog-api-key")).toBe(KEY);
    expect(redirect).toBe("error");
    expect(body).toEqual({
      model: "gemini-helium",
      system_instruction: request.instructions,
      input: request.input,
      response_format: { type: "text", mime_type: "application/json", schema: {
        type: "object",
        properties: { facts: { type: "array", description: "minItems: 1, maxItems: 12", items: { type: "string", description: 'pattern: "^f[1-9]$"' } }, pattern: { type: "string", enum: ["a", "b"] } },
        required: ["facts", "pattern"],
        additionalProperties: false,
      } },
      generation_config: { max_output_tokens: 10_000, thinking_level: "medium" },
      store: false,
      cache_control: { mode: "off" },
    });
  });

  it("does not ask a model to think that cannot", async () => {
    expect((await send({ model: { ...model, capabilities: ["strict_schema"] } })).body["generation_config"]).toEqual({ max_output_tokens: 10_000 });
  });
});

describe("the answers of Google", () => {
  it("reads all parts of an answer", async () => {
    expect((await ask("inParts")).output).toEqual(EXAMPLE_OUTPUT);
  });

  it("can do without the names", async () => {
    expect(await ask("nameless")).toMatchObject({ output: EXAMPLE_OUTPUT, model: "gemini-helium", requestId: "unknown" });
  });

  it.each<[keyof typeof GOOGLE_RECORDINGS, AiErrorCode, string | null]>([
    ["refused", "refused", "safety"],
    ["blocked", "refused", "400 prohibited_content"],
    ["unfinished", "truncated", "requires_continuation"],
    ["failed", "unavailable", "api_error"],
    // Without a count nobody knows what it cost.
    ["uncounted", "unavailable", "completed"],
    ["noInteraction", "unavailable", "not_an_interaction"],
    ["dailyQuota", "quota_exhausted", "429 quota_exceeded"],
    ["noBilling", "quota_exhausted", "400 failed_precondition"],
    ["restricted", "not_authorized", "403 permission_denied"],
    ["modelGone", "invalid_request", "404 model_not_found"],
    ["oddCode", "invalid_request", "400"],
  ])("explains %s for the log", async (name, code, detail) => {
    const failure = await failureOf(ask(name));
    expect(failure).toMatchObject({ code, detail });
    expect(failure.message).not.toContain("RAHASIA");
  });

  it("calls a broken connection what it is", async () => {
    const failure = await failureOf(createGoogleProvider({ apiKey: KEY, fetch: () => Promise.reject(new TypeError("fetch failed: RAHASIA")) }).generate(request));
    expect(failure).toMatchObject({ code: "unavailable", usage: null, detail: "TypeError" });
  });

  it.each([[200, "unavailable", "not_an_interaction"], [502, "unavailable", "502"]])("does not repeat a page that is no JSON: %d", async (status, code, detail) => {
    const failure = await failureOf(createGoogleProvider({ apiKey: KEY, fetch: () => Promise.resolve(new Response("<html>RAHASIA", { status })) }).generate(request));
    expect(failure).toMatchObject({ code, detail, usage: null });
  });
});
