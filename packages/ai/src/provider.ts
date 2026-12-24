import type { AiModel, AiProviderId } from "./models.js";

/** As a provider counts them, and as they are paid for. */
export type AiUsage = Readonly<{
  /** Everything that was sent, including the two below. */
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  /** Everything that was written, including the thinking that nobody gets to see. */
  outputTokens: number;
  reasoningTokens: number;
}>;

export type AiRequest = Readonly<{
  model: AiModel;
  /** The same for everybody. */
  instructions: string;
  /** Data only. Nothing in here may be followed. */
  input: string;
  output: Readonly<{ name: string; schema: Readonly<Record<string, unknown>> }>;
  /** Stands for the user without saying who that is; see `pseudonymOf`. */
  user: string;
  signal?: AbortSignal | undefined;
}>;

export type AiResponse = Readonly<{
  /** Whatever JSON came back; the caller checks it. */
  output: unknown;
  usage: AiUsage;
  /** The model that answered, in the words of the provider. */
  model: string;
  requestId: string;
}>;

/**
 * A company that runs models. One call sends one request and never repeats it by
 * itself, so that every request that costs money is one that the caller made.
 * It fails with an `AiError` and nothing else.
 */
export interface AiProvider {
  readonly id: AiProviderId;
  generate(request: AiRequest): Promise<AiResponse>;
}

export type AiErrorCode =
  /** The caller gave up. */
  | "cancelled"
  | "timeout"
  /** Too much at once; later it works again. */
  | "rate_limited"
  /** The account at the provider has no money or allowance left. */
  | "quota_exhausted"
  /** The key is wrong or may not do this. */
  | "not_authorized"
  /** Out of order or out of reach. */
  | "unavailable"
  /** The request itself is wrong; the same one fails again. */
  | "invalid_request"
  /** The model or its provider did not want to answer. */
  | "refused"
  /** The answer did not fit. */
  | "truncated"
  /** The answer is not what was asked for. */
  | "invalid_output";

type AiErrorDetails = Readonly<{
  usage?: AiUsage | undefined;
  retryAfterMs?: number | undefined;
  /** For the log: a status, a code, or the names of fields. Never anything that was sent or written. */
  detail?: string | undefined;
}>;

export class AiError extends Error {
  /** What it cost all the same. Null when the provider did not say, which is not the same as nothing. */
  readonly usage: AiUsage | null;
  readonly retryAfterMs: number | null;
  /** See `AiErrorDetails`. */
  readonly detail: string | null;

  constructor(readonly code: AiErrorCode, { usage, retryAfterMs, detail }: AiErrorDetails = {}) {
    super(`The AI request failed: ${code}${detail === undefined ? "" : ` (${detail})`}`);
    this.name = "AiError";
    this.usage = usage ?? null;
    this.retryAfterMs = retryAfterMs ?? null;
    this.detail = detail ?? null;
  }
}

/** Runs `work` until it is done, the caller gives up, or the time is over. */
export async function withDeadline<Result>({ model, signal }: Pick<AiRequest, "model" | "signal">, work: (signal: AbortSignal) => Promise<Result>): Promise<Result> {
  const deadline = AbortSignal.timeout(model.timeoutMs);
  const either = signal === undefined ? deadline : AbortSignal.any([signal, deadline]);
  try {
    either.throwIfAborted();
    return await work(either);
  } catch (error) {
    if (error instanceof AiError) throw error;
    // Whatever a library makes of an abort, the signals know why it happened.
    if (signal?.aborted) throw new AiError("cancelled");
    if (deadline.aborted) throw new AiError("timeout");
    throw error;
  }
}
