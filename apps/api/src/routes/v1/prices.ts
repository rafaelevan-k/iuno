import {
  CommitPriceImportSchema,
  InstrumentParamsSchema,
  PreviewPriceImportSchema,
  PriceHistoryQuerySchema,
  RecordPriceSchema,
  type CommitPriceImport,
  type PreviewPriceImport,
  type PriceHistoryQuery,
  type RecordPrice,
} from "@iuno/contracts";
import { Router } from "express";

import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

/** Both take a whole file. */
export const PRICE_IMPORT_PATHS = ["/imports/prices/preview", "/imports/prices/commit"];

/** Mount behind `requireSession` and `provideUserServices`, and before the routes of `/imports/:importId`. */
export function createPriceRouter() {
  const router = Router();

  router.post(
    "/market-snapshots",
    validateRequest({ body: RecordPriceSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { body } = getValidatedRequest<{ body: RecordPrice }>(response);
      const { snapshot, unchanged } = await getUserServices(response).prices.record(body, context);
      return { status: unchanged ? 200 : 201, body: snapshot };
    }),
  );

  router.get(
    "/instruments/:instrumentId/prices",
    validateRequest({ params: InstrumentParamsSchema, query: PriceHistoryQuerySchema }),
    async (_request, response) => {
      const { params, query } = getValidatedRequest<{ params: { instrumentId: string }; query: PriceHistoryQuery }>(response);
      response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).prices.history(params.instrumentId, query));
    },
  );

  // Stores nothing, so it needs no idempotency key.
  router.post("/imports/prices/preview", validateRequest({ body: PreviewPriceImportSchema }), async (_request, response) => {
    const { body } = getValidatedRequest<{ body: PreviewPriceImport }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).prices.previewImport(body));
  });

  router.post(
    "/imports/prices/commit",
    validateRequest({ body: CommitPriceImportSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { body } = getValidatedRequest<{ body: CommitPriceImport }>(response);
      return { status: 200, body: await getUserServices(response).prices.commitImport(body, context) };
    }),
  );

  return router;
}
