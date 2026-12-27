import { FailedJobParamsSchema } from "@iuno/contracts";
import { Router } from "express";

import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

/** Mount behind `requireSession` and `provideUserServices`. */
export function createHealthRouter() {
  const router = Router();

  router.get("/data-health", async (_request, response) => {
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).dataHealth.get());
  });

  router.post("/data-health/refresh", idempotentMutation(async (_request, response) => ({ status: 202, body: await getUserServices(response).dataHealth.refresh() })));

  router.get("/system-health", async (_request, response) => {
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).systemHealth.get());
  });

  router.post("/system-health/jobs/:jobId/retry", validateRequest({ params: FailedJobParamsSchema }), idempotentMutation(async (_request, response) => {
    const { params } = getValidatedRequest<{ params: { jobId: string } }>(response);
    return { status: 202, body: await getUserServices(response).systemHealth.retryJob(params.jobId) };
  }));

  return router;
}
