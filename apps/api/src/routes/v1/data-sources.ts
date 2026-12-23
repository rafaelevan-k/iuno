import { ImportIndicatorsSchema, IndicatorParamsSchema, RecordIndicatorSchema, type ImportIndicators, type Indicator, type RecordIndicator } from "@iuno/contracts";
import { Router } from "express";

import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

/** Mount behind `requireSession` and `provideUserServices`. */
export function createDataSourceRouter() {
  const router = Router();

  router.get("/data-sources", async (_request, response) => {
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).dataSources.overview());
  });

  router.get("/indicators", async (_request, response) => {
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).indicators.overview());
  });

  router.get("/indicators/:indicator/values", validateRequest({ params: IndicatorParamsSchema }), async (_request, response) => {
    const { params } = getValidatedRequest<{ params: { indicator: Indicator } }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).indicators.history(params.indicator));
  });

  router.post("/indicators", validateRequest({ body: RecordIndicatorSchema }), idempotentMutation(async (_request, response, context) => {
    const { body } = getValidatedRequest<{ body: RecordIndicator }>(response);
    const { value, unchanged } = await getUserServices(response).indicators.record(body, context);
    return { status: unchanged ? 200 : 201, body: value };
  }));

  router.post("/imports/indicators", validateRequest({ body: ImportIndicatorsSchema }), idempotentMutation(async (_request, response, context) => {
    const { body } = getValidatedRequest<{ body: ImportIndicators }>(response);
    return { status: 200, body: await getUserServices(response).indicators.importFile(body, context) };
  }));

  return router;
}
