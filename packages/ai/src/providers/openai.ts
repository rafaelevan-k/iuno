import OpenAI from "openai";
import type { Response, ResponseCreateParamsNonStreaming, ResponseUsage } from "openai/resources/responses/responses";

import { AiError, withDeadline, type AiErrorCode, type AiProvider, type AiRequest, type AiResponse, type AiUsage } from "../provider.js";

/** Fixed, so that no environment variable can send the data somewhere else. */
const BASE_URL = "https://api.openai.com/v1";

/** 429 means two things: too fast, or no money left. Waiting only helps with the first. */
const QUOTA_CODES = new Set([
  "insufficient_quota", "credit_balance_exhausted",
  "organization_spend_limit_exceeded", "project_spend_limit_exceeded", "api_key_spend_limit_exceeded", "organization_usage_limit_exceeded",
]);

const FAILURES: Partial<Record<NonNullable<Response["error"]>["code"], AiErrorCode>> = {
  rate_limit_exceeded: "rate_limited",
  invalid_prompt: "refused",
  bio_policy: "refused",
  misalignment_policy_violation: "refused",
  data_residency_mismatch: "not_authorized",
};

export function createOpenAiProvider({ apiKey, fetch }: { apiKey: string; fetch?: typeof globalThis.fetch }): AiProvider {
  const client = new OpenAI({
    apiKey, baseURL: BASE_URL, organization: null, project: null,
    // Its log would repeat what was sent.
    logLevel: "off",
    maxRetries: 0,
    ...(fetch === undefined ? {} : { fetch }),
  });
  return {
    id: "openai",
    generate: (request) => withDeadline(request, async (signal) => {
      let response: Response;
      try {
        // The signal ends it in time; the limit of the library only has to stay out of the way.
        response = await client.responses.create(toBody(request), { signal, timeout: 2 * request.model.timeoutMs });
      } catch (error) {
        throw signal.aborted ? error : toAiError(error);
      }
      return readAnswer(response);
    }),
  };
}

function toBody({ model, instructions, input, output, user }: AiRequest): ResponseCreateParamsNonStreaming {
  return {
    model: model.id,
    instructions,
    input: [{ role: "user", content: [{ type: "input_text", text: input }] }],
    // Without a breakpoint nothing is put in the cache. That costs a quarter more
    // than plain input and only lasts half an hour, while one person asks for a
    // few explanations a month.
    prompt_cache_options: { mode: "explicit" },
    text: { format: { type: "json_schema", name: output.name, strict: true, schema: output.schema } },
    ...(model.capabilities.includes("reasoning_effort") ? { reasoning: { effort: model.options.effort as OpenAI.ReasoningEffort } } : {}),
    max_output_tokens: model.limits.outputTokens,
    store: model.options.store,
    safety_identifier: user,
  };
}

function toUsage({ input_tokens, input_tokens_details, output_tokens, output_tokens_details }: ResponseUsage): AiUsage {
  return {
    inputTokens: input_tokens,
    // Compatible servers and older models leave some of these out.
    cachedInputTokens: input_tokens_details?.cached_tokens ?? 0,
    cacheWriteTokens: input_tokens_details?.cache_write_tokens ?? 0,
    outputTokens: output_tokens,
    reasoningTokens: output_tokens_details?.reasoning_tokens ?? 0,
  };
}

function readAnswer({ id, model, status, error, incomplete_details, output, usage: counted }: Response): AiResponse {
  const usage = counted == null ? undefined : toUsage(counted);
  if (error != null) throw new AiError(FAILURES[error.code] ?? "unavailable", { usage, detail: codeOf(error.code) });

  const contents = (output ?? []).flatMap((item) => item.type === "message" && item.phase !== "commentary" ? item.content : []);
  if (contents.some(({ type }) => type === "refusal")) throw new AiError("refused", { usage });
  if (status === "incomplete") {
    const reason = incomplete_details?.reason;
    throw new AiError(reason === "content_filter" ? "refused" : "truncated", { usage, detail: codeOf(reason) });
  }
  if (status !== "completed" || usage === undefined) throw new AiError("unavailable", { usage, detail: codeOf(status) });

  const text = contents.flatMap((content) => content.type === "output_text" ? [content.text] : []).join("");
  try {
    return { output: JSON.parse(text) as unknown, usage, model, requestId: id };
  } catch {
    throw new AiError("invalid_output", { usage, detail: "not_json" });
  }
}

function toAiError(error: unknown): AiError {
  if (!(error instanceof OpenAI.APIError)) return new AiError("unavailable", { detail: error instanceof Error ? error.name : undefined });
  const { status, code, type, headers } = error as InstanceType<typeof OpenAI.APIError>;
  const details = { detail: [status, codeOf(code ?? type)].filter((part) => part !== undefined).join(" ") || undefined, retryAfterMs: retryAfterOf(headers) };
  if (status === undefined || status >= 500) return new AiError("unavailable", details);
  if (status === 429) return new AiError([code, type].some((name) => name != null && QUOTA_CODES.has(name)) ? "quota_exhausted" : "rate_limited", details);
  if (status === 401 || status === 403) return new AiError("not_authorized", details);
  return new AiError("invalid_request", details);
}

/** Codes are fixed words. Anything else may repeat what was sent. */
const codeOf = (value: string | null | undefined) => value != null && /^[a-z][a-z0-9_]{0,63}$/.test(value) ? value : undefined;

/** Seconds or a date in the one, milliseconds in the other. */
function retryAfterOf(headers: Headers | undefined): number | undefined {
  const milliseconds = headers?.get("retry-after-ms");
  if (milliseconds != null && /^\d+(\.\d+)?$/.test(milliseconds)) return Math.ceil(Number(milliseconds));
  const value = headers?.get("retry-after");
  if (value == null) return undefined;
  const wait = /^\d+(\.\d+)?$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - Date.now();
  return Number.isNaN(wait) ? undefined : Math.max(0, Math.ceil(wait));
}
