import { Router } from "express";

import { getUserServices } from "../../http/user-services.js";

/** Mount behind `requireSession` and `provideUserServices`. */
export function createAiRouter() {
  const router = Router();

  router.get("/ai/models", async (_request, response) => {
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).aiModels.list());
  });

  router.get("/ai/usage", async (_request, response) => {
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).aiUsage.get());
  });

  return router;
}
