import { CorporateActionParamsSchema, InstrumentParamsSchema, RecordCorporateActionSchema, type RecordCorporateAction } from "@iuno/contracts";
import { Router } from "express";

import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

type Params = { params: { instrumentId: string } };

/** Mount behind `requireSession` and `provideUserServices`. */
export function createCorporateActionRouter() {
  const router = Router();
  const path = "/instruments/:instrumentId/corporate-actions";

  router.get(path, validateRequest({ params: InstrumentParamsSchema }), async (_request, response) => {
    const { params } = getValidatedRequest<Params>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).corporateActions.list(params.instrumentId));
  });

  router.post(
    path,
    validateRequest({ params: InstrumentParamsSchema, body: RecordCorporateActionSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { params, body } = getValidatedRequest<Params & { body: RecordCorporateAction }>(response);
      return { status: 201, body: await getUserServices(response).corporateActions.record(params.instrumentId, body, context) };
    }),
  );

  router.delete(
    `${path}/:actionId`,
    validateRequest({ params: CorporateActionParamsSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { params } = getValidatedRequest<{ params: { instrumentId: string; actionId: string } }>(response);
      await getUserServices(response).corporateActions.cancel(params.instrumentId, params.actionId, context);
      return { status: 204 };
    }),
  );

  return router;
}
