import OpenAI from "openai";
import type { ChatCompletion, ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions";

import type { CompatibleServer } from "../config.js";
import { AiError, withDeadline, type AiErrorCode, type AiProvider, type AiRequest, type AiResponse } from "../provider.js";
import { codeOf, countOf, detailOf, parseAnswer, retryAfterOf, toCommonSchema, unreachable } from "./shared.js";

/** Some servers begin an answer before they know that it fails, and then say so inside it. */
type Fault = Readonly<{ code?: string | number | null }>;
type Completion = Omit<Partial<ChatCompletion>, "choices"> & Readonly<{ error?: Fault | null; choices?: readonly (ChatCompletion["choices"][number] & Readonly<{ error?: Fault | null }>)[] }>;

const FAILURES: Readonly<Record<string, AiErrorCode>> = { length: "truncated", content_filter: "refused" };

/**
 * For every server that speaks the Chat Completions of OpenAI. That is the part
 * that all of them know: OpenRouter, DeepSeek, Groq, Ollama, and many more.
 */
export function createCompatibleProvider({ baseUrl, apiKey, model: { provider: id }, fetch }: CompatibleServer & Readonly<{ fetch?: typeof globalThis.fetch }>): AiProvider {
  const client = new OpenAI({
    apiKey, baseURL: baseUrl, organization: null, project: null,
    // Its log would repeat what was sent.
    logLevel: "off",
    maxRetries: 0,
    // The user agreed to this address, not to one that it points to.
    fetchOptions: { redirect: "error" },
    ...(fetch === undefined ? {} : { fetch }),
  });
  const isOpenRouter = new URL(baseUrl).hostname === "openrouter.ai";
  return {
    id,
    generate: (request) => withDeadline(request, async (signal) => {
      let completion: Completion;
      try {
        completion = await client.chat.completions.create({ ...toBody(request), ...(isOpenRouter ? OPENROUTER_RULES : {}) }, { signal, timeout: 2 * request.model.timeoutMs });
      } catch (error) {
        throw signal.aborted ? error : toAiError(error);
      }
      return readAnswer(completion, request);
    }),
  };
}

/**
 * OpenRouter passes a request on to a company of its choice. This leaves out the
 * ones that keep what they get, and the ones that would ignore the schema.
 * https://openrouter.ai/docs/guides/routing/provider-selection
 */
const OPENROUTER_RULES = { provider: { data_collection: "deny", require_parameters: true } };

/** No pseudonym: not every server has a place for one. */
function toBody({ model, instructions, input, output }: AiRequest): ChatCompletionCreateParamsNonStreaming {
  const schema = toCommonSchema(output.schema);
  const isStrict = model.capabilities.includes("strict_schema");
  return {
    model: model.id,
    messages: [
      { role: "system", content: isStrict ? instructions : `${instructions}\n\nJawab hanya dengan satu objek JSON, tanpa teks lain, yang mengikuti JSON Schema ini:\n${JSON.stringify(schema)}` },
      { role: "user", content: input },
    ],
    response_format: isStrict ? { type: "json_schema", json_schema: { name: output.name, strict: true, schema } } : { type: "json_object" },
    // The older name, because it is the one that all of them know.
    max_tokens: model.limits.outputTokens,
  };
}

function readAnswer({ id, model, choices, usage: counted, error }: Completion, request: AiRequest): AiResponse {
  const usage = counted == null ? undefined : {
    inputTokens: counted.prompt_tokens,
    cachedInputTokens: countOf(counted.prompt_tokens_details?.cached_tokens),
    cacheWriteTokens: 0,
    outputTokens: counted.completion_tokens,
    reasoningTokens: countOf(counted.completion_tokens_details?.reasoning_tokens),
  };
  const choice = choices?.[0];
  const fault = error ?? choice?.error;
  if (fault != null) {
    const status = typeof fault.code === "number" ? fault.code : undefined;
    throw new AiError(failureOf(status, fault.code), { usage, detail: detailOf(status, fault.code) });
  }
  if (choice?.message.refusal) throw new AiError("refused", { usage });
  const reason = choice?.finish_reason;
  if (reason !== "stop" || usage === undefined) throw new AiError(FAILURES[String(reason)] ?? "unavailable", { usage, detail: usage === undefined ? "no_usage" : codeOf(reason) });
  return parseAnswer(withoutFence(choice!.message.content ?? ""), { usage, model: model ?? request.model.id, requestId: id || "unknown" });
}

/** Models that are not held to a schema like to wrap their JSON for a reader. */
const withoutFence = (text: string) => /^\s*```(?:json)?\s*\n([\s\S]*?)\n\s*```\s*$/.exec(text)?.[1] ?? text;

function toAiError(error: unknown): AiError {
  if (!(error instanceof OpenAI.APIError)) return unreachable(error);
  const { status, code, type, headers } = error as InstanceType<typeof OpenAI.APIError>;
  return new AiError(failureOf(status, code), { detail: detailOf(status, code ?? type), retryAfterMs: retryAfterOf(headers) });
}

function failureOf(status: number | undefined, code: unknown): AiErrorCode {
  if (status === undefined || status >= 500 || status === 408) return "unavailable";
  if (status === 402 || code === "insufficient_quota") return "quota_exhausted";
  if (status === 429) return "rate_limited";
  return status === 401 || status === 403 ? "not_authorized" : "invalid_request";
}
