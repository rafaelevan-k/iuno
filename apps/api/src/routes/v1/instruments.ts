import {
  CreateInstrumentSchema,
  InstrumentComparisonQuerySchema,
  InstrumentListQuerySchema,
  InstrumentParamsSchema,
  MergeInstrumentSchema,
  UpdateInstrumentSchema,
  type CreateInstrument,
  type InstrumentComparisonQuery,
  type InstrumentListQuery,
  type MergeInstrument,
  type UpdateInstrument,
} from "@iuno/contracts";
import { Router } from "express";

import { etagOf } from "../../http/etag.js";
import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

type Params = { params: { instrumentId: string } };

/** Mount behind `requireSession` and `provideUserServices`. */
export function createInstrumentRouter() {
  const router = Router();

  router.get("/instruments", validateRequest({ query: InstrumentListQuerySchema }), async (_request, response) => {
    const { query } = getValidatedRequest<{ query: InstrumentListQuery }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).instruments.list(query));
  });

  router.get("/instruments/compare", validateRequest({ query: InstrumentComparisonQuerySchema }), async (_request, response) => {
    const { query } = getValidatedRequest<{ query: InstrumentComparisonQuery }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).comparison.compare(query.ids));
  });

  router.get("/instruments/:instrumentId", validateRequest({ params: InstrumentParamsSchema }), async (_request, response) => {
    const { params } = getValidatedRequest<Params>(response);
    const instrument = await getUserServices(response).instruments.get(params.instrumentId);
    response.status(200).set("Cache-Control", "no-store").set("ETag", etagOf(instrument)).json(instrument);
  });

  router.get("/instruments/:instrumentId/metrics", validateRequest({ params: InstrumentParamsSchema }), async (_request, response) => {
    const { params } = getValidatedRequest<Params>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).metrics.get(params.instrumentId));
  });

  router.post(
    "/instruments",
    validateRequest({ body: CreateInstrumentSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { body } = getValidatedRequest<{ body: CreateInstrument }>(response);
      const instrument = await getUserServices(response).instruments.create(body, context);
      return { status: 201, headers: { ETag: etagOf(instrument), Location: `/v1/instruments/${instrument.id}` }, body: instrument };
    }),
  );

  router.patch(
    "/instruments/:instrumentId",
    validateRequest({ params: InstrumentParamsSchema, body: UpdateInstrumentSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { params, body } = getValidatedRequest<Params & { body: UpdateInstrument }>(response);
      const instrument = await getUserServices(response).instruments.update(params.instrumentId, body, context);
      return { status: 200, headers: { ETag: etagOf(instrument) }, body: instrument };
    }),
  );

  router.post(
    "/instruments/:instrumentId/merge",
    validateRequest({ params: InstrumentParamsSchema, body: MergeInstrumentSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { params, body } = getValidatedRequest<Params & { body: MergeInstrument }>(response);
      return { status: 200, body: await getUserServices(response).instruments.merge(params.instrumentId, body.intoId, context) };
    }),
  );

  return router;
}
