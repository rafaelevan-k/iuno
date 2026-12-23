import { RecommendationRepository, type IunoDatabase } from "@iuno/db";
import type { PriceMaxAge } from "@iuno/domain/prices";
import { decide, toDecisionInput } from "@iuno/domain/recommendation";

import { JobError } from "../jobs/job.js";
import { explain } from "./explanation.js";
import { loadActivePolicy, loadPolicy } from "./policy.js";
import { readSnapshot, toRecord, toSnapshotRow } from "./record.js";
import { takeSnapshot } from "./snapshot.js";

export type RecommendationWork = { requestId: string; userId: string; traceId: string };

const UNFINISHED = ["pending", "evaluating"] as const;

/**
 * Works a request out. Everything is decided on the stored snapshot, so doing
 * this again after a crash gives the same answer, and only the first one that
 * finishes is published.
 */
export async function createRecommendation(db: IunoDatabase, { requestId, userId, traceId }: RecommendationWork, { priceMaxAge }: { priceMaxAge?: PriceMaxAge | undefined } = {}): Promise<void> {
  const recommendations = new RecommendationRepository(db, userId);
  const context = { traceId, actorType: "worker" } as const;
  const request = await recommendations.findRequest(requestId);
  if (request === undefined) throw new JobError("REQUEST_NOT_FOUND", { retry: false });
  if (!await recommendations.withRequestTransaction(context, (own) => own.moveRequest(requestId, UNFINISHED, "evaluating"))) return;

  const frozen = await recommendations.findSnapshot(requestId)
    ?? await recommendations.freeze(requestId, toSnapshotRow(await takeSnapshot(request, { db, userId, policy: await loadActivePolicy(db), priceMaxAge })));
  const snapshot = readSnapshot(frozen);
  const decision = decide(toDecisionInput(snapshot), await loadPolicy(db, snapshot.policyVersion));
  const record = toRecord(snapshot, decision, explain(snapshot, decision), new Date());

  await recommendations.withRequestTransaction(context, async (own) => {
    // Somebody else may have finished or cancelled it by now.
    if (await own.moveRequest(requestId, UNFINISHED, "completed")) await own.publish(requestId, record);
  });
}

/** Tells whoever waits that no recommendation is coming. */
export async function giveUpRecommendation(db: IunoDatabase, { requestId, userId, traceId }: RecommendationWork): Promise<void> {
  await new RecommendationRepository(db, userId).withRequestTransaction({ traceId, actorType: "worker" }, (own) => own.moveRequest(requestId, UNFINISHED, "failed"));
}
