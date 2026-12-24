import { JournalEntryParamsSchema, JournalQuerySchema, WriteJournalEntrySchema, type JournalQuery, type WriteJournalEntry } from "@iuno/contracts";
import { Router } from "express";

import { etagOf } from "../../http/etag.js";
import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

type Params = { params: { entryId: string } };
type Body = { body: WriteJournalEntry };

/**
 * Mount behind `requireSession` and `provideUserServices`. Never let a mutation
 * answer with the text of an entry: `idempotentMutation` stores the answer.
 */
export function createJournalRouter() {
  const router = Router();
  const params = JournalEntryParamsSchema;

  router.get("/journal", validateRequest({ query: JournalQuerySchema }), async (_request, response) => {
    const { query } = getValidatedRequest<{ query: JournalQuery }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).journal.list(query));
  });

  router.get("/journal/:entryId", validateRequest({ params }), async (_request, response) => {
    const entry = await getUserServices(response).journal.get(getValidatedRequest<Params>(response).params.entryId);
    response.status(200).set("Cache-Control", "no-store").set("ETag", etagOf(entry)).json(entry);
  });

  router.post("/journal", validateRequest({ body: WriteJournalEntrySchema }), idempotentMutation(async (_request, response, context) => {
    const receipt = await getUserServices(response).journal.create(getValidatedRequest<Body>(response).body, context);
    return { status: 201, headers: { ETag: etagOf(receipt), Location: `/v1/journal/${receipt.id}` }, body: receipt };
  }));

  router.put("/journal/:entryId", validateRequest({ params, body: WriteJournalEntrySchema }), idempotentMutation(async (_request, response, context) => {
    const { params: { entryId }, body } = getValidatedRequest<Params & Body>(response);
    const receipt = await getUserServices(response).journal.replace(entryId, body, context);
    return { status: 200, headers: { ETag: etagOf(receipt) }, body: receipt };
  }));

  router.delete("/journal/:entryId", validateRequest({ params }), idempotentMutation(async (_request, response, context) => {
    await getUserServices(response).journal.remove(getValidatedRequest<Params>(response).params.entryId, context);
    return { status: 204 };
  }));

  router.post("/journal/:entryId/restore", validateRequest({ params }), idempotentMutation(async (_request, response, context) => {
    const receipt = await getUserServices(response).journal.restore(getValidatedRequest<Params>(response).params.entryId, context);
    return { status: 200, headers: { ETag: etagOf(receipt) }, body: receipt };
  }));

  return router;
}
