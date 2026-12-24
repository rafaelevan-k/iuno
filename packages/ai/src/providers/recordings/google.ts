import { EXAMPLE_OUTPUT } from "../../testing/index.js";
import type { Recording, Situation } from "./replay.js";

/*
 * What the Interactions API answers, cut down to what matters here. Written
 * after its reference, because there was no key to record real answers with:
 * https://ai.google.dev/api/interactions-api
 */

const usage = { total_input_tokens: 3_120, total_cached_tokens: 1_024, total_output_tokens: 860, total_thought_tokens: 620, total_tool_use_tokens: 0, total_tokens: 4_600 };
const interaction = (status: string, content: object[], changes: object = {}) =>
  ({ id: "v1_0123456789abcdef", object: "interaction", model: "gemini-helium", status, steps: [{ type: "thought", signature: "c2lnbmF0dXJl" }, { type: "model_output", content }], usage, ...changes });
const text = (value: string) => ({ type: "text", text: value });
const failure = (status: number, code: string, headers: Record<string, string> = {}): Recording => ({ status, headers, body: { error: { code, message: "The request said: RAHASIA" } } });

const written = JSON.stringify(EXAMPLE_OUTPUT);

export const GOOGLE_USAGE = { inputTokens: 3_120, cachedInputTokens: 1_024, cacheWriteTokens: 0, outputTokens: 1_480, reasoningTokens: 620 };

export const GOOGLE_RECORDINGS = {
  answered: { status: 200, body: interaction("completed", [text(written)]) },
  refused: { status: 200, body: interaction("failed", [], { errors: [{ code: "safety", message: "RAHASIA" }] }) },
  truncated: { status: 200, body: interaction("incomplete", [text(written.slice(0, 200))]) },
  notJson: { status: 200, body: interaction("completed", [text("Tentu! Ini penjelasannya: RAHASIA")]) },
  rateLimited: failure(429, "rate_limit_exceeded", { "retry-after": "7" }),
  quotaExhausted: failure(402, "payment_required"),
  notAuthorized: failure(401, "authentication"),
  unavailable: failure(503, "service_unavailable"),
  invalidRequest: failure(400, "invalid_request"),
  // The rest is particular to this provider.
  inParts: { status: 200, body: interaction("completed", [text(written.slice(0, 300)), text(written.slice(300))]) },
  nameless: { status: 200, body: interaction("completed", [text(written)], { id: null, model: null }) },
  unfinished: { status: 200, body: interaction("requires_continuation", []) },
  blocked: failure(400, "prohibited_content"),
  failed: { status: 200, body: interaction("failed", [], { errors: [{ code: "api_error", message: "RAHASIA" }], usage: null }) },
  uncounted: { status: 200, body: interaction("completed", [text(written)], { usage: null }) },
  noInteraction: { status: 200, body: { answer: "RAHASIA" } },
  dailyQuota: failure(429, "quota_exceeded"),
  noBilling: failure(400, "failed_precondition"),
  restricted: failure(403, "permission_denied"),
  modelGone: failure(404, "model_not_found"),
  oddCode: failure(400, "RAHASIA: isi permintaan"),
} satisfies Record<string, Recording> & Record<Situation, Recording>;
