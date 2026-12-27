import { CreateProductEventSchema, type CreateProductEvent } from "@iuno/contracts";
import { Router } from "express";

import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

/** Mount behind `requireSession` and `provideUserServices`. */
export function createProductEventRouter() {
  const router = Router();

  router.post("/product-events", validateRequest({ body: CreateProductEventSchema }), async (_request, response) => {
    const { body } = getValidatedRequest<{ body: CreateProductEvent }>(response);
    await getUserServices(response).productEvents.add(body);
    response.status(204).end();
  });

  return router;
}
