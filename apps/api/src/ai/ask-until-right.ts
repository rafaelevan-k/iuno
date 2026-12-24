import { setTimeout as sleep } from "node:timers/promises";

import { correctionOf, correctionOfShape, prepareTask, type AiCorrection, type AiErrorCode, type AiTask, type Violation } from "@iuno/ai";
import type { ExplanationFallback } from "@iuno/contracts";
import type { AiSubject } from "@iuno/db";

import { MAX_REQUESTS_PER_ANSWER } from "./budget.js";
import type { AiGateway } from "./gateway.js";

/** Both requests and the wait between them. */
export const AI_LIMIT_MS = 75_000;
/** With less than this left, a second request would only cost money. */
const SHORTEST_REQUEST_MS = 15_000;
const LONGEST_WAIT_MS = 10_000;
const USUAL_WAIT_MS = 2_000;

const REASON_OF: Readonly<Record<AiErrorCode, ExplanationFallback>> = {
  cancelled: "provider_failed",
  timeout: "provider_failed",
  rate_limited: "provider_failed",
  unavailable: "provider_failed",
  invalid_request: "provider_failed",
  quota_exhausted: "account_problem",
  not_authorized: "account_problem",
  refused: "answer_rejected",
  truncated: "answer_rejected",
  invalid_output: "answer_rejected",
};

/** The provider is out of order, not the answer, so somebody else may do better. */
const isOutOfOrder = (reason: ExplanationFallback) => reason === "provider_failed" || reason === "account_problem";

type Verdict<Output> = Readonly<{ version: string; violations: readonly Violation[]; /** Null as long as something is wrong. */ output: Output | null }>;

type Question<Context, Output> = Readonly<{
  task: AiTask<Context, Output>;
  context: Context;
  subject: AiSubject;
  includesJournal?: boolean;
  judge: (output: Output) => Verdict<Output>;
  /** Runs before a request leaves, with the provider that will get it. Throwing stops everything. */
  beforeSending?: (provider: string) => Promise<void>;
  /** Runs before a second request, and the wait for it. Throws when nobody waits for an answer any more; `beforeSending` can do the same. */
  assertWanted?: () => Promise<void>;
  signal?: AbortSignal | undefined;
}>;

export type RightAnswer<Output> =
  | Readonly<{ status: "answered"; output: Output; provider: string; model: string; validatorVersion: string }>
  | Readonly<{ status: "failed"; reason: ExplanationFallback }>;

/**
 * Asks until an answer has nothing wrong with it: once, and once more with what
 * was wrong, after a short wait, or at the backup that the user chose.
 */
export async function askUntilRight<Context, Output>(
  ai: AiGateway,
  { task, context, subject, includesJournal, judge, beforeSending, assertWanted, signal }: Question<Context, Output>,
): Promise<RightAnswer<Output>> {
  const { main, backup } = await ai.chooseModels();
  const deadline = Date.now() + AI_LIMIT_MS;
  let model = main;
  let correction: AiCorrection | undefined;
  let reason: ExplanationFallback = "provider_failed";
  for (let attempt = 1; attempt <= MAX_REQUESTS_PER_ANSWER; attempt += 1) {
    const limitMs = deadline - Date.now();
    if (attempt > 1) {
      if (limitMs < SHORTEST_REQUEST_MS) break;
      // Somebody who gave up does not want to pay for a second answer.
      await assertWanted?.();
    }
    const { provider } = model;
    const answer = await ai.ask({
      prepared: prepareTask(task, { model, context, correction }),
      promptVersion: task.promptVersion,
      subject, includesJournal, judge, signal, limitMs,
      beforeSending: beforeSending && (() => beforeSending(provider)),
    });
    signal?.throwIfAborted();
    if (answer.status === "not_asked") {
      // After a first answer, that one says more about what went wrong.
      if (attempt === 1 && answer.obstacle !== "too_many_requests") reason = answer.obstacle;
      break;
    }
    if (answer.status === "answered") {
      const { output, violations, version } = answer.verdict;
      if (output !== null) return { status: "answered", output, provider, model: answer.model, validatorVersion: version };
      correction = correctionOf(answer.output, violations);
      reason = "answer_rejected";
      continue;
    }
    const { code, detail, retryAfterMs } = answer.error;
    reason = REASON_OF[code];
    if (backup !== null && model !== backup && isOutOfOrder(reason)) {
      // The user chose this one for such a moment. `ask` still looks at its consent, its evaluation, and the budget.
      model = backup;
      continue;
    }
    if (code === "invalid_output") {
      correction = correctionOfShape(detail);
      continue;
    }
    if (code !== "rate_limited" && code !== "unavailable") break;
    const waitMs = retryAfterMs ?? USUAL_WAIT_MS;
    if (waitMs > LONGEST_WAIT_MS || attempt === MAX_REQUESTS_PER_ANSWER) break;
    await sleep(waitMs, undefined, { signal });
  }
  return { status: "failed", reason };
}
