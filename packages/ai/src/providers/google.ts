import { z } from "zod";

import { AiError, withDeadline, type AiErrorCode, type AiProvider, type AiRequest, type AiResponse } from "../provider.js";
import { codeOf, countOf, detailOf, parseAnswer, retryAfterOf, toCommonSchema, unreachable } from "./shared.js";

/*
 * Speaks to the Interactions API directly. The library of Google would bring
 * WebSockets, protocol buffers, and a sign-in of its own for this one request.
 * https://ai.google.dev/api/interactions-api
 */
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
const API_REVISION = "2026-05-20";

const count = z.number().int().nonnegative().nullish();
const FaultSchema = z.object({ code: z.union([z.string(), z.number()]).nullish() });
/** Only what is read here. The rest may change without breaking anything. */
const InteractionSchema = z.object({
  id: z.string().nullish(),
  model: z.string().nullish(),
  status: z.string(),
  steps: z.array(z.object({ type: z.string(), content: z.array(z.object({ type: z.string(), text: z.string().nullish() })).nullish() })).nullish(),
  errors: z.array(FaultSchema).nullish(),
  usage: z.object({ total_input_tokens: count, total_cached_tokens: count, total_output_tokens: count, total_thought_tokens: count }).nullish(),
});
type Interaction = z.infer<typeof InteractionSchema>;
const FailureSchema = z.object({ error: FaultSchema });

/** https://ai.google.dev/gemini-api/docs/api-errors#generation-blocked-codes */
const BLOCKED = new Set(["safety", "recitation", "language", "prohibited_content", "spii", "blocklist", "content_blocked"]);

export function createGoogleProvider({ apiKey, fetch = globalThis.fetch }: { apiKey: string; fetch?: typeof globalThis.fetch }): AiProvider {
  return {
    id: "google",
    generate: (request) => withDeadline(request, async (signal) => {
      let response: Response;
      let content: unknown;
      try {
        response = await fetch(ENDPOINT, {
          method: "POST",
          // The key goes in a header, because addresses end up in logs.
          headers: { "content-type": "application/json", "api-revision": API_REVISION, "x-goog-api-key": apiKey },
          body: JSON.stringify(toBody(request)),
          redirect: "error",
          signal,
        });
        content = await response.json().catch((error: unknown) => { if (signal.aborted) throw error; return null; });
      } catch (error) {
        throw signal.aborted ? error : unreachable(error);
      }
      if (!response.ok) throw toAiError(response, content);
      const interaction = InteractionSchema.safeParse(content);
      if (!interaction.success) throw new AiError("unavailable", { detail: "not_an_interaction" });
      return readAnswer(interaction.data, request);
    }),
  };
}

function toBody({ model, instructions, input, output }: AiRequest) {
  // There is no place for a pseudonym here, so Google gets none.
  return {
    model: model.id,
    system_instruction: instructions,
    input,
    response_format: { type: "text", mime_type: "application/json", schema: toCommonSchema(output.schema) },
    generation_config: {
      max_output_tokens: model.limits.outputTokens,
      ...(model.capabilities.includes("reasoning_effort") ? { thinking_level: model.options.effort } : {}),
    },
    // Google keeps every conversation for up to 55 days unless it is told not to.
    store: model.options.store,
    // Putting something in the cache costs a quarter more from January 2027 on.
    cache_control: { mode: "off" },
  };
}

function readAnswer({ id, model, status, steps, errors, usage: counted }: Interaction, request: AiRequest): AiResponse {
  const usage = counted?.total_input_tokens == null ? undefined : {
    inputTokens: counted.total_input_tokens,
    cachedInputTokens: countOf(counted.total_cached_tokens),
    cacheWriteTokens: 0,
    // This provider counts the thinking apart from the rest.
    outputTokens: countOf(counted.total_output_tokens) + countOf(counted.total_thought_tokens),
    reasoningTokens: countOf(counted.total_thought_tokens),
  };
  const fault = codeOf(errors?.[0]?.code);
  if (fault !== undefined && BLOCKED.has(fault)) throw new AiError("refused", { usage, detail: fault });
  if (status === "incomplete" || status === "requires_continuation") throw new AiError("truncated", { usage, detail: status });
  if (status !== "completed" || usage === undefined) throw new AiError("unavailable", { usage, detail: fault ?? codeOf(status) });
  const text = (steps ?? []).flatMap((step) => step.type === "model_output" ? step.content ?? [] : []).flatMap((part) => part.type === "text" ? [part.text ?? ""] : []).join("");
  return parseAnswer(text, { usage, model: model ?? request.model.id, requestId: id ?? "unknown" });
}

function toAiError({ status, headers }: Response, content: unknown): AiError {
  const code = codeOf(FailureSchema.safeParse(content).data?.error.code);
  const details = { detail: detailOf(status, code), retryAfterMs: retryAfterOf(headers) };
  const failure: AiErrorCode = code !== undefined && BLOCKED.has(code) ? "refused"
    : status >= 500 || status === 408 ? "unavailable"
      : status === 402 || code === "quota_exceeded" || code === "failed_precondition" ? "quota_exhausted"
        : status === 429 ? "rate_limited"
          : status === 401 || status === 403 ? "not_authorized"
            : "invalid_request";
  return new AiError(failure, details);
}
