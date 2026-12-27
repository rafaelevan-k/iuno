import {
  ResolveSyncConflictSchema,
  SyncBatchEnvelopeSchema,
  SyncChangeQuerySchema,
  SyncConflictParamsSchema,
  type ResolveSyncConflict,
  type SyncBatchEnvelope,
  type SyncChangeQuery,
} from "@iuno/contracts";
import { Router } from "express";

import { idempotentMutation } from "../../http/idempotency.js";
import { traceIdOf } from "../../http/tracing.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

export const SYNC_BATCH_PATH = "/sync/batch";
/** Fifty journal entries of the longest kind, each with what it was before. */
export const SYNC_BATCH_BODY_LIMIT = "4mb";

/**
 * Mount behind `requireSession` and `provideUserServices`. The answers about
 * conflicts and changes hold journal texts, so none of them may be stored.
 */
export function createSyncRouter() {
  const router = Router();

  // Not an `idempotentMutation`: each operation has an ID of its own.
  router.post(SYNC_BATCH_PATH, validateRequest({ body: SyncBatchEnvelopeSchema }), async (request, response) => {
    const { body } = getValidatedRequest<{ body: SyncBatchEnvelope }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).sync.apply(body, { traceId: traceIdOf(response) }));
  });

  router.get("/sync/changes", validateRequest({ query: SyncChangeQuerySchema }), async (_request, response) => {
    const { query } = getValidatedRequest<{ query: SyncChangeQuery }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).sync.changes(query));
  });

  router.get("/sync/conflicts", async (_request, response) => {
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).sync.conflicts());
  });

  // Not an `idempotentMutation`: it stores nothing.
  router.post("/sync/conflicts/:operationId/preview", validateRequest({ params: SyncConflictParamsSchema, body: ResolveSyncConflictSchema }), async (request, response) => {
    const { params, body } = getValidatedRequest<{ params: { operationId: string }; body: ResolveSyncConflict }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).sync.preview(params.operationId, body, { traceId: traceIdOf(response) }));
  });

  router.post("/sync/conflicts/:operationId/resolve", validateRequest({ params: SyncConflictParamsSchema, body: ResolveSyncConflictSchema }), idempotentMutation(async (_request, response, context) => {
    const { params, body } = getValidatedRequest<{ params: { operationId: string }; body: ResolveSyncConflict }>(response);
    return { status: 200, body: await getUserServices(response).sync.resolve(params.operationId, body, context) };
  }));

  return router;
}
