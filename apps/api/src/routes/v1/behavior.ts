import { BehaviorSignalParamsSchema, BehaviorSignalQuerySchema, CorrectBehaviorSignalSchema, type BehaviorSignalQuery, type BehaviorSignalReceipt, type CorrectBehaviorSignal } from "@iuno/contracts";
import { Router } from "express";

import { etagOf } from "../../http/etag.js";
import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

type Params = { params: { signalId: string } };

const answerWith = (receipt: BehaviorSignalReceipt) => ({ status: 200, headers: { ETag: etagOf(receipt) }, body: receipt });

/**
 * Mount behind `requireSession` and `provideUserServices`. Never let a mutation
 * answer with the signal itself: `idempotentMutation` stores the answer.
 */
export function createBehaviorRouter() {
  const router = Router();
  const params = BehaviorSignalParamsSchema;

  router.get("/behavior/signals", validateRequest({ query: BehaviorSignalQuerySchema }), async (_request, response) => {
    const { query } = getValidatedRequest<{ query: BehaviorSignalQuery }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).behavior.list(query));
  });

  router.get("/behavior/signals/:signalId", validateRequest({ params }), async (_request, response) => {
    const signal = await getUserServices(response).behavior.get(getValidatedRequest<Params>(response).params.signalId);
    response.status(200).set("Cache-Control", "no-store").set("ETag", etagOf(signal)).json(signal);
  });

  router.post("/behavior/signals/:signalId/confirm", validateRequest({ params }), idempotentMutation(async (_request, response, context) =>
    answerWith(await getUserServices(response).behavior.confirm(getValidatedRequest<Params>(response).params.signalId, context))));

  router.put("/behavior/signals/:signalId/correction", validateRequest({ params, body: CorrectBehaviorSignalSchema }), idempotentMutation(async (_request, response, context) => {
    const { params: { signalId }, body } = getValidatedRequest<Params & { body: CorrectBehaviorSignal }>(response);
    return answerWith(await getUserServices(response).behavior.correct(signalId, body, context));
  }));

  router.post("/behavior/signals/:signalId/dismiss", validateRequest({ params }), idempotentMutation(async (_request, response, context) =>
    answerWith(await getUserServices(response).behavior.dismiss(getValidatedRequest<Params>(response).params.signalId, context))));

  router.delete("/behavior/signals/:signalId", validateRequest({ params }), idempotentMutation(async (_request, response, context) => {
    await getUserServices(response).behavior.remove(getValidatedRequest<Params>(response).params.signalId, context);
    return { status: 204 };
  }));

  return router;
}
