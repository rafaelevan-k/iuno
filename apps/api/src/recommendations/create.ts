import { RecommendationRepository, type IunoDatabase, type RecommendationStage } from "@iuno/db";
import type { JournalKey } from "@iuno/config";
import type { PriceMaxAge } from "@iuno/domain/prices";
import { decideInStages, toDecisionInput } from "@iuno/domain/recommendation";
import { reportError, withSpan } from "@iuno/telemetry/node";

import { AiGateway } from "../ai/gateway.js";
import type { AiRuntime } from "../ai/runtime.js";
import { updateBehaviorSignals } from "../behavior/detection.js";
import { JobError, withinTime, type JobFailure } from "../jobs/job.js";
import { JournalCipher } from "../journal/cipher.js";
import { loadActivePolicy, loadPolicy } from "./policy.js";
import { readSnapshot, toRecord, toSnapshotRow } from "./record.js";
import { RequestOver } from "./request-over.js";
import { takeSnapshot } from "./snapshot.js";
import { writeExplanation } from "./synthesis.js";
import { assertPublishable } from "./validate.js";

export type RecommendationWork = { requestId: string; userId: string; traceId: string };

/** How long each stage of one attempt may take. The attempt as a whole has the limit of its job. */
export const STAGE_LIMITS_MS: Readonly<Record<RecommendationStage, number>> = {
  data: 30_000,
  eligibility: 15_000,
  scoring: 15_000,
  allocation: 15_000,
  explanation: 90_000,
  validation: 15_000,
};
/** From the request until the answer, all attempts and the time between them included. */
export const TOTAL_LIMIT_MS = 10 * 60_000;

type Options = {
  priceMaxAge?: PriceMaxAge | undefined;
  /** Iuno uses its own fixed sentences without it. */
  ai?: AiRuntime | undefined;
  /** Without them no signal is found that needs the journal. */
  journalKeys?: readonly JournalKey[] | undefined;
  /** Aborted when the job is over its time. */
  signal?: AbortSignal;
  stageLimitsMs?: Partial<Record<RecommendationStage, number>>;
};

/**
 * Works a request out. Everything is decided on the stored snapshot, so doing
 * this again after a crash gives the same answer, and only the first one that
 * finishes is published.
 */
export async function createRecommendation(db: IunoDatabase, work: RecommendationWork, options: Options = {}): Promise<void> {
  try {
    await workOut(db, work, options);
  } catch (error) {
    if (!(error instanceof RequestOver)) throw error;
  }
}

async function workOut(db: IunoDatabase, { requestId, userId, traceId }: RecommendationWork, { priceMaxAge, ai, journalKeys, signal, stageLimitsMs }: Options) {
  const recommendations = new RecommendationRepository(db, userId);
  const context = { traceId, actorType: "worker" } as const;
  const request = await recommendations.findRequest(requestId);
  if (request === undefined) throw new JobError("REQUEST_NOT_FOUND", { retry: false });
  const deadline = request.requestedAt.getTime() + TOTAL_LIMIT_MS;

  /** Between two stages is where a request can be stopped. */
  async function inStage<Result>(stage: RecommendationStage, perform: () => Result | Promise<Result>): Promise<Result> {
    signal?.throwIfAborted();
    if (Date.now() > deadline) throw new JobError("TIMEOUT", { retry: false });
    if (!await recommendations.withRequestTransaction(context, (own) => own.reportProgress(requestId, { type: "stage", stage }))) throw new RequestOver();
    return withSpan("recommendation_stage", { stage }, () => withinTime(stageLimitsMs?.[stage] ?? STAGE_LIMITS_MS[stage], async () => perform()));
  }

  const { snapshot, policy } = await inStage("data", async () => {
    const earlier = await recommendations.findSnapshot(requestId);
    // A profile that was confirmed a moment ago counts at once.
    if (earlier === undefined) await refreshSignals(db, { userId, traceId }, journalKeys);
    const frozen = earlier ?? await recommendations.freeze(requestId, toSnapshotRow(await takeSnapshot(request, { db, userId, policy: await loadActivePolicy(db), priceMaxAge })));
    const stored = readSnapshot(frozen);
    return { snapshot: stored, policy: await loadPolicy(db, stored.policyVersion) };
  });
  const stages = decideInStages(toDecisionInput(snapshot), policy);
  let step = stages.next();
  while (!step.done) step = await inStage(step.value, () => stages.next());
  const decision = step.value;
  const gateway = ai && new AiGateway(db, ai, { userId, traceId });
  const { explanation, author } = await inStage("explanation", () => writeExplanation(snapshot, decision, { requestId, gateway, recommendations, signal }));
  const record = await inStage("validation", () => {
    const outcome = toRecord(snapshot, decision, explanation, author, new Date());
    assertPublishable(outcome);
    return outcome;
  });

  signal?.throwIfAborted();
  await recommendations.withRequestTransaction(context, async (own) => {
    // It may have been cancelled during the last stage.
    if (await own.reportProgress(requestId, { type: "completed" })) await own.publish(requestId, record);
  });
}

/** With the signals as they were when they cannot be brought up to date; that is no reason to give no answer. */
async function refreshSignals(db: IunoDatabase, { userId, traceId }: Pick<RecommendationWork, "userId" | "traceId">, journalKeys: readonly JournalKey[] | undefined) {
  try {
    await updateBehaviorSignals(db, userId, { traceId, journalCipher: journalKeys && new JournalCipher(journalKeys) });
  } catch (error) {
    reportError("signals_not_updated", error);
  }
}

/** Tells whoever waits that it takes longer, or that no recommendation is coming. */
export async function reportFailedAttempt(db: IunoDatabase, { requestId, userId, traceId }: RecommendationWork, { code, willRetry }: Pick<JobFailure, "code" | "willRetry">): Promise<void> {
  await new RecommendationRepository(db, userId).withRequestTransaction({ traceId, actorType: "worker" }, (own) =>
    own.reportProgress(requestId, { type: willRetry ? "retrying" : "failed", reason: code === "TIMEOUT" ? "timeout" : "error" }));
}
