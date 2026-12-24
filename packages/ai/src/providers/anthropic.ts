import Anthropic from "@anthropic-ai/sdk";
import type { Message, MessageCreateParamsNonStreaming, OutputConfig, Usage } from "@anthropic-ai/sdk/resources/messages";

import { AiError, withDeadline, type AiErrorCode, type AiProvider, type AiRequest, type AiResponse, type AiUsage } from "../provider.js";
import { codeOf, countOf, describeKeywords, detailOf, parseAnswer, retryAfterOf, unreachable } from "./shared.js";

/** Fixed, so that no environment variable can send the data somewhere else. */
const BASE_URL = "https://api.anthropic.com";

const FAILURES: Readonly<Record<string, AiErrorCode>> = {
  max_tokens: "truncated",
  model_context_window_exceeded: "truncated",
  refusal: "refused",
  schema_enforcement_failed: "invalid_output",
};

/*
 * A refusal is not passed on to another Claude model (`fallbacks`), although
 * Anthropic can do that: Iuno only uses models that it has judged, and has its
 * own sentences when there is no answer.
 */
export function createAnthropicProvider({ apiKey, fetch }: { apiKey: string; fetch?: typeof globalThis.fetch }): AiProvider {
  const client = new Anthropic({
    apiKey, baseURL: BASE_URL,
    // Its log and its traces could repeat what was sent.
    logLevel: "off",
    openTelemetry: false,
    maxRetries: 0,
    ...(fetch === undefined ? {} : { fetch }),
  });
  return {
    id: "anthropic",
    generate: (request) => withDeadline(request, async (signal) => {
      let message: Message;
      try {
        // The signal ends it in time; the limit of the library only has to stay out of the way.
        message = await client.messages.create(toBody(request), { signal, timeout: 2 * request.model.timeoutMs });
      } catch (error) {
        throw signal.aborted ? error : toAiError(error);
      }
      return readAnswer(message);
    }),
  };
}

function toBody({ model, instructions, input, output, user }: AiRequest): MessageCreateParamsNonStreaming {
  return {
    model: model.id,
    system: instructions,
    messages: [{ role: "user", content: input }],
    // Without `cache_control` nothing is put in the cache, which would cost a quarter more than plain input.
    output_config: {
      format: { type: "json_schema", schema: describeKeywords(output.schema, isEnforced) },
      ...(model.capabilities.includes("reasoning_effort") ? { effort: model.options.effort as NonNullable<OutputConfig["effort"]> } : {}),
    },
    max_tokens: model.limits.outputTokens,
    metadata: { user_id: user },
  };
}

/** https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules */
const isEnforced = (keyword: string, value: unknown) => keyword !== "maxItems" && !(keyword === "minItems" && Number(value) > 1);

function toUsage({ input_tokens, cache_read_input_tokens, cache_creation_input_tokens, output_tokens, output_tokens_details }: Usage): AiUsage {
  const [cachedInputTokens, cacheWriteTokens] = [countOf(cache_read_input_tokens), countOf(cache_creation_input_tokens)];
  return {
    // This provider counts the cache apart from the rest.
    inputTokens: input_tokens + cachedInputTokens + cacheWriteTokens,
    cachedInputTokens, cacheWriteTokens,
    outputTokens: output_tokens,
    reasoningTokens: countOf(output_tokens_details?.thinking_tokens),
  };
}

function readAnswer(message: Message): AiResponse {
  const { id, model, stop_reason: reason, content, usage: counted } = message;
  // An answer that is no message at all, such as the page of a proxy.
  if (counted == null) throw new AiError("unavailable", { detail: codeOf(reason) });
  const usage = toUsage(counted);
  if (reason !== "end_turn") throw new AiError(FAILURES[String(reason)] ?? "unavailable", { usage, detail: codeOf(reason) });
  const text = content.flatMap((block) => block.type === "text" ? [block.text] : []).join("");
  return parseAnswer(text, { usage, model, requestId: id });
}

function toAiError(error: unknown): AiError {
  if (!(error instanceof Anthropic.APIError)) return unreachable(error);
  const { status, type, errorCode, headers } = error as InstanceType<typeof Anthropic.APIError>;
  const details = { detail: detailOf(status, errorCode ?? type), retryAfterMs: retryAfterOf(headers) };
  if (status === undefined || status >= 500) return new AiError("unavailable", details);
  if (status === 402 || errorCode === "enforced_spend_limit_reached") return new AiError("quota_exhausted", details);
  if (status === 429) return new AiError("rate_limited", details);
  if (status === 401 || status === 403) return new AiError("not_authorized", details);
  return new AiError("invalid_request", details);
}
