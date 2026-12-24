import { EXAMPLE_OUTPUT } from "../../testing/index.js";

/*
 * What the Responses API answers, cut down to what matters here. Written after
 * its reference, because there was no key to record real answers with:
 * https://developers.openai.com/api/docs/api-reference/responses
 */

type Recording = Readonly<{ status: number; headers?: Record<string, string>; body: unknown }>;

const usage = {
  input_tokens: 3_120, input_tokens_details: { cached_tokens: 1_024, cache_write_tokens: 0 },
  output_tokens: 1_480, output_tokens_details: { reasoning_tokens: 620 },
  total_tokens: 4_600,
};
const response = (changes: object) => ({
  id: "resp_0123456789abcdef", object: "response", created_at: 1_798_070_400, model: "gpt-5.6-sol",
  status: "completed", error: null, incomplete_details: null, store: false, output: [], usage, ...changes,
});
const message = (...content: object[]) => ({ id: "msg_0123456789abcdef", type: "message", role: "assistant", status: "completed", phase: "final_answer", content });
const text = (value: string) => ({ type: "output_text", text: value, annotations: [], logprobs: [] });
const thinking = { id: "rs_0123456789abcdef", type: "reasoning", summary: [] };
const failure = (status: number, error: object, headers: Record<string, string> = {}): Recording =>
  ({ status, headers: { "x-request-id": "req_0123456789abcdef", ...headers }, body: { error: { message: "The request said: RAHASIA", param: null, ...error } } });

const written = JSON.stringify(EXAMPLE_OUTPUT);

export const OPENAI_USAGE = { inputTokens: 3_120, cachedInputTokens: 1_024, cacheWriteTokens: 0, outputTokens: 1_480, reasoningTokens: 620 };

export const OPENAI_RECORDINGS = {
  answered: { status: 200, body: response({ output: [thinking, message(text(written))] }) },
  refused: { status: 200, body: response({ output: [message({ type: "refusal", refusal: "Maaf, saya tidak bisa membantu dengan RAHASIA." })] }) },
  truncated: { status: 200, body: response({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [thinking, message(text(written.slice(0, 200)))] }) },
  notJson: { status: 200, body: response({ output: [message(text("Tentu! Ini penjelasannya: RAHASIA"))] }) },
  rateLimited: failure(429, { type: "requests", code: "slow_down" }, { "retry-after": "7" }),
  quotaExhausted: failure(429, { type: "insufficient_quota", code: "credit_balance_exhausted" }),
  notAuthorized: failure(401, { type: "invalid_request_error", code: "invalid_api_key" }),
  unavailable: failure(503, { type: "server_error", code: "server_is_overloaded" }),
  invalidRequest: failure(400, { type: "invalid_request_error", code: "invalid_json_schema" }),
  // The rest is particular to this provider.
  filtered: { status: 200, body: response({ status: "incomplete", incomplete_details: { reason: "content_filter" }, output: [] }) },
  commented: { status: 200, body: response({ output: [{ ...message(text("Sebentar, saya periksa dulu.")), phase: "commentary" }, message(text(written))] }) },
  inParts: { status: 200, body: response({ output: [message(text(written.slice(0, 300)), text(written.slice(300)))] }) },
  failed: { status: 200, body: response({ status: "failed", error: { code: "server_error", message: "RAHASIA" }, usage: null }) },
  blocked: { status: 200, body: response({ status: "failed", error: { code: "invalid_prompt", message: "RAHASIA" } }) },
  stillRunning: { status: 200, body: response({ status: "in_progress", usage: null }) },
  regionBlocked: failure(403, { type: "invalid_request_error", code: "unsupported_country_region_territory" }),
  modelGone: failure(404, { type: "invalid_request_error", code: "model_not_found" }),
  spendLimit: failure(429, { type: "billing_error", code: "project_spend_limit_exceeded" }),
  oddCode: failure(400, { type: "invalid_request_error", code: "RAHASIA: isi permintaan" }),
} satisfies Record<string, Recording>;

export type OpenAiRecording = keyof typeof OPENAI_RECORDINGS;

/** Stands in for the network. Remembers what was sent, and never answers "silence". */
export function replay(name: OpenAiRecording | "silence") {
  const sent: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  const fetch: typeof globalThis.fetch = (url, init) => {
    sent.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(init?.body as string) as Record<string, unknown> });
    if (name === "silence") return new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("This operation was aborted", "AbortError")), { once: true });
    });
    const { status, headers, body }: Recording = OPENAI_RECORDINGS[name];
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } }));
  };
  return { fetch, sent };
}
