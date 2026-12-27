import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { DataExportParamsSchema } from "@iuno/contracts";
import { Router } from "express";

import { idempotentMutation } from "../../http/idempotency.js";
import { getSignedInUser, requireRecentAuth } from "../../http/session.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

/** Mount behind `requireSession` and `provideUserServices`. */
export function createPrivacyRouter() {
  const router = Router();

  router.post(
    "/privacy/export",
    requireRecentAuth,
    idempotentMutation(async (_request, response, context) => ({
      status: 202,
      body: await getUserServices(response).dataExports.request(getSignedInUser(response).sessionId, context),
    })),
  );

  router.get("/privacy/export", async (_request, response) => {
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).dataExports.current(getSignedInUser(response).sessionId));
  });

  router.get(
    "/privacy/export/:exportId/download",
    validateRequest({ params: DataExportParamsSchema }),
    async (_request, response) => {
      const { params } = getValidatedRequest<{ params: { exportId: string } }>(response);
      const { fileName, sizeBytes, content } = await getUserServices(response).dataExports.download(params.exportId, getSignedInUser(response).sessionId);
      response.status(200).set("Cache-Control", "no-store").type("application/zip").attachment(fileName).set("Content-Length", String(sizeBytes));
      // What goes wrong from here on breaks the connection, so nobody takes half a file for a whole one.
      await pipeline(Readable.from(content), response);
    },
  );

  return router;
}
