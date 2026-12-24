import { EXAMPLE_OUTPUT } from "../../testing/index.js";
import type { Recording, Situation } from "./replay.js";

/*
 * What servers answer that speak like OpenAI, cut down to what matters here.
 * Written after the references of OpenRouter, DeepSeek, Groq and Ollama, because
 * there was no key to record real answers with.
 */

const usage = { prompt_tokens: 3_120, completion_tokens: 1_480, total_tokens: 4_600, prompt_tokens_details: { cached_tokens: 1_024 }, completion_tokens_details: { reasoning_tokens: 620 } };
const completion = (finish_reason: string | null, content: string | null, changes: object = {}, message: object = {}) =>
  ({ id: "gen-0123456789abcdef", object: "chat.completion", created: 1_798_070_400, model: "vendor/model-1", choices: [{ index: 0, finish_reason, message: { role: "assistant", content, refusal: null, ...message } }], usage, ...changes });
const failure = (status: number, code: string | number | null, headers: Record<string, string> = {}): Recording => ({ status, headers, body: { error: { code, message: "The request said: RAHASIA" } } });

const written = JSON.stringify(EXAMPLE_OUTPUT);

export const COMPATIBLE_USAGE = { inputTokens: 3_120, cachedInputTokens: 1_024, cacheWriteTokens: 0, outputTokens: 1_480, reasoningTokens: 620 };

export const COMPATIBLE_RECORDINGS = {
  answered: { status: 200, body: completion("stop", written) },
  refused: { status: 200, body: completion("content_filter", null) },
  truncated: { status: 200, body: completion("length", written.slice(0, 200)) },
  notJson: { status: 200, body: completion("stop", "Tentu! Ini penjelasannya: RAHASIA") },
  rateLimited: failure(429, 429, { "retry-after": "7" }),
  quotaExhausted: failure(402, 402),
  notAuthorized: failure(401, "invalid_api_key"),
  unavailable: failure(503, 503),
  invalidRequest: failure(422, "invalid_request_error"),
  // The rest differs from server to server.
  fenced: { status: 200, body: completion("stop", `\`\`\`json\n${written}\n\`\`\`\n`) },
  // DeepSeek puts spaces where the text was not JSON.
  blank: { status: 200, body: completion("stop", "    ") },
  declined: { status: 200, body: completion("stop", null, {}, { refusal: "Maaf, RAHASIA." }) },
  // OpenRouter answers 200 before it knows that the company behind it fails.
  failedLater: { status: 200, body: { ...completion(null, null), choices: undefined, usage: undefined, error: { code: 502, message: "RAHASIA" } } },
  failedMidway: { status: 200, body: completion("error", "{", { choices: [{ index: 0, finish_reason: "error", message: { role: "assistant", content: "{" }, error: { code: 429, message: "RAHASIA" } }] }) },
  uncounted: { status: 200, body: completion("stop", written, { usage: undefined }) },
  sparse: { status: 200, body: completion("stop", written, { id: "", model: undefined, usage: { prompt_tokens: 3_120, completion_tokens: 1_480 } }) },
  noCompletion: { status: 200, body: { answer: "RAHASIA" } },
  noQuota: failure(429, "insufficient_quota"),
  tooSlow: failure(408, null),
  forbidden: failure(403, 403),
} satisfies Record<string, Recording> & Record<Situation, Recording>;
