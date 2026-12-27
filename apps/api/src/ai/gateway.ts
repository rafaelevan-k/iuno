import { AiError, costOf, hasPrices, largestCostOf, type AiErrorCode, type PreparedTask } from "@iuno/ai";
import type { AiObstacle } from "@iuno/contracts";
import { AiUsageRepository, UserSettingsRepository, type AiOutcome, type AiSubject, type IunoDatabase } from "@iuno/db";
import { DEFAULT_SETTINGS } from "@iuno/domain/profile";
import { log, recordMetric, withSpan } from "@iuno/telemetry/node";

import { findObstacle, MAX_REQUESTS_PER_ANSWER, readPermissions } from "./budget.js";
import { chooseModels, type AiRuntime, type ChosenModels } from "./runtime.js";

/** Nothing was worked out, so nothing has to be paid. After anything else the cost is what the provider says, or unknown. */
const FREE_FAILURES: ReadonlySet<AiErrorCode> = new Set(["rate_limited", "quota_exhausted", "not_authorized", "unavailable", "invalid_request"]);

type Question<Output, Verdict> = Readonly<{
  prepared: PreparedTask<Output>;
  promptVersion: string;
  /** What it is for. Each has its own small number of requests. */
  subject: AiSubject;
  /** It holds entries of the journal, which need a consent of their own. */
  includesJournal?: boolean | undefined;
  /** Runs when nothing is in the way any more, right before the request leaves. Throwing keeps it here. */
  beforeSending?: (() => Promise<void>) | undefined;
  /** What is wrong with an answer. Runs before the request is written off as a success. */
  judge: (output: Output) => Verdict;
  signal?: AbortSignal | undefined;
  /** Gives up after this, whatever the model may take. */
  limitMs: number;
}>;

export type Answer<Output, Verdict> =
  | Readonly<{ status: "answered"; output: Output; verdict: Verdict; model: string }>
  | Readonly<{ status: "failed"; error: AiError }>
  | Readonly<{ status: "not_asked"; obstacle: AiObstacle | "too_many_requests" }>;

/**
 * The only way to a model. Before anything is sent it makes sure that the model
 * passed its evaluation, that the user agreed to its provider, that AI is on,
 * and that the budget holds the most that this request can cost; that amount is
 * set aside first, so requests at the same time cannot spend the same money.
 */
export class AiGateway {
  constructor(
    private readonly db: IunoDatabase,
    private readonly runtime: AiRuntime,
    private readonly owner: Readonly<{ userId: string; traceId: string }>,
  ) {}

  /** Whom the user wants to be asked. Whether that is possible only shows in `ask`. */
  async chooseModels(): Promise<ChosenModels> {
    return chooseModels(this.runtime, await new UserSettingsRepository(this.db, this.owner.userId).get() ?? DEFAULT_SETTINGS);
  }

  async ask<Output, Verdict extends Readonly<{ violations: readonly Readonly<{ code: string }>[] }>>(
    { prepared, promptVersion, subject, includesJournal, beforeSending, judge, signal, limitMs }: Question<Output, Verdict>,
  ): Promise<Answer<Output, Verdict>> {
    const { providers, idrPerUsd } = this.runtime;
    const { userId, traceId } = this.owner;
    const { model } = prepared;
    const provider = providers.get(model.provider);
    if (provider === undefined) return { status: "not_asked", obstacle: "not_configured" };
    if (!hasPrices(model)) return { status: "not_asked", obstacle: "no_price" };

    const reservedCost = largestCostOf(model, prepared.inputTokens, idrPerUsd).idr;
    const usage = new AiUsageRepository(this.db, userId);
    const reservation = await usage.withBudgetTransaction({ traceId }, async (own, transaction) => {
      const obstacle = findObstacle(this.runtime, await readPermissions(transaction, userId), model, () => reservedCost, { includesJournal: includesJournal ?? false });
      if (obstacle !== null) return { obstacle };
      // Counts what an earlier attempt of the same job sent, so a crash that repeats itself does not keep spending.
      if (await own.countFor(subject) >= MAX_REQUESTS_PER_ANSWER) return { obstacle: "too_many_requests" as const };
      return { id: await own.reserve({ subject, provider: provider.id, model: model.id, promptVersion, reservedCost, idrPerUsd }) };
    });
    if (reservation.id === undefined) return { status: "not_asked", obstacle: reservation.obstacle };

    try {
      await beforeSending?.();
    } catch (error) {
      await usage.settle(reservation.id, { outcome: "cancelled", durationMs: 0, usage: null, cost: { idr: "0", usd: "0" } });
      throw error;
    }
    const about = { provider: provider.id, purpose: subject.purpose };
    return withSpan("ai_request", about, async (span) => {
      const startedAt = performance.now();
      const durationSoFar = () => Math.round(performance.now() - startedAt);
      const settle = async (ending: AiOutcome) => {
        await usage.settle(reservation.id, ending);
        const { outcome, durationMs, cost, usage: tokens } = ending;
        span.add({ outcome });
        recordMetric("ai.duration", durationMs, { ...about, outcome });
        if (cost !== null) recordMetric("ai.cost", Number(cost.usd), { ...about, outcome });
        if (tokens !== null) recordMetric("ai.tokens", tokens.inputTokens + tokens.outputTokens, { ...about, outcome });
      };
      const deadline = AbortSignal.timeout(limitMs);
      try {
        const response = await prepared.send({ provider, userId, signal: signal === undefined ? deadline : AbortSignal.any([signal, deadline]) });
        const durationMs = durationSoFar();
        const verdict = judge(response.output);
        const problems = [...new Set(verdict.violations.map(({ code }) => code))];
        const outcome = problems.length === 0 ? "succeeded" : "rejected";
        await settle({ outcome, problems, durationMs, usage: response.usage, cost: costOf(model, response.usage, idrPerUsd) });
        log("ai_request_completed", { ...about, outcome, durationMs });
        return { status: "answered", output: response.output, verdict, model: response.model };
      } catch (error) {
        if (!(error instanceof AiError)) throw error;
        const failure = error.code === "cancelled" && signal?.aborted !== true ? new AiError("timeout") : error;
        const durationMs = durationSoFar();
        await settle({
          outcome: failure.code,
          durationMs,
          usage: failure.usage,
          cost: failure.usage !== null ? costOf(model, failure.usage, idrPerUsd) : FREE_FAILURES.has(failure.code) ? { idr: "0", usd: "0" } : null,
        });
        span.fail();
        log("ai_request_failed", { ...about, durationMs }, failure);
        return { status: "failed", error: failure };
      }
    });
  }
}
