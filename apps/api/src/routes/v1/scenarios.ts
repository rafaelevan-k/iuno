import { ScenarioParametersSchema, type ScenarioParameters } from "@iuno/contracts";
import { Router } from "express";

import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";
import { SCENARIO_OPTIONS } from "../../scenarios/options.js";

/** Mount behind `requireSession` and `provideUserServices`. */
export function createScenarioRouter() {
  const router = Router();

  router.get("/scenarios", (_request, response) => {
    response.status(200).set("Cache-Control", "no-store").json(SCENARIO_OPTIONS);
  });

  // Stores nothing, so it needs no idempotency key.
  router.post("/scenarios", validateRequest({ body: ScenarioParametersSchema }), async (_request, response) => {
    const { body } = getValidatedRequest<{ body: ScenarioParameters }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).scenarios.run(body));
  });

  return router;
}
