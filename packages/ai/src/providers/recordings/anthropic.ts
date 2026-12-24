import { EXAMPLE_OUTPUT } from "../../testing/index.js";
import type { Recording, Situation } from "./replay.js";

/*
 * What the Messages API answers, cut down to what matters here. Written after
 * its reference, because there was no key to record real answers with:
 * https://platform.claude.com/docs/en/api/messages
 */

const usage = {
  input_tokens: 2_000, cache_creation_input_tokens: 96, cache_read_input_tokens: 1_024,
  output_tokens: 1_480, output_tokens_details: { thinking_tokens: 620 }, service_tier: "standard",
};
const message = (stop_reason: string, content: object[], changes: object = {}) =>
  ({ id: "msg_0123456789abcdef", type: "message", role: "assistant", model: "claude-opus-5-6", stop_reason, stop_sequence: null, stop_details: null, content, usage, ...changes });
const text = (value: string) => ({ type: "text", text: value, citations: null });
const thinking = { type: "thinking", thinking: "", signature: "c2lnbmF0dXJl" };
const failure = (status: number, type: string, { headers = {}, details }: { headers?: Record<string, string>; details?: object } = {}): Recording =>
  ({ status, headers: { "request-id": "req_0123456789abcdef", ...headers }, body: { type: "error", error: { type, message: "The request said: RAHASIA", ...(details && { details }) }, request_id: "req_0123456789abcdef" } });

const written = JSON.stringify(EXAMPLE_OUTPUT);

export const ANTHROPIC_USAGE = { inputTokens: 3_120, cachedInputTokens: 1_024, cacheWriteTokens: 96, outputTokens: 1_480, reasoningTokens: 620 };

export const ANTHROPIC_RECORDINGS = {
  answered: { status: 200, body: message("end_turn", [thinking, text(written)]) },
  refused: { status: 200, body: message("refusal", [], { stop_details: { type: "refusal", category: null, explanation: "RAHASIA" } }) },
  truncated: { status: 200, body: message("max_tokens", [thinking, text(written.slice(0, 200))]) },
  notJson: { status: 200, body: message("end_turn", [text("Tentu! Ini penjelasannya: RAHASIA")]) },
  rateLimited: failure(429, "rate_limit_error", { headers: { "retry-after": "7" } }),
  quotaExhausted: failure(402, "billing_error"),
  notAuthorized: failure(401, "authentication_error"),
  unavailable: failure(529, "overloaded_error"),
  invalidRequest: failure(400, "invalid_request_error"),
  // The rest is particular to this provider.
  unfitting: { status: 200, body: message("schema_enforcement_failed", [text(written.slice(0, 80))]) },
  tooLong: { status: 200, body: message("model_context_window_exceeded", []) },
  paused: { status: 200, body: message("pause_turn", []) },
  noMessage: { status: 200, body: { answer: "RAHASIA" } },
  spendLimit: failure(429, "rate_limit_error", { details: { error_code: "enforced_spend_limit_reached" } }),
  notAllowed: failure(403, "permission_error"),
  modelGone: failure(404, "not_found_error"),
} satisfies Record<string, Recording> & Record<Situation, Recording>;
