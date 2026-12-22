import {
  RecordConsentSchema,
  ReplaceSettingsSchema,
  UpdateOnboardingSchema,
  type RecordConsent,
  type ReplaceSettings,
  type UpdateOnboarding,
} from "@iuno/contracts";
import { Router } from "express";

import { etagOf } from "../../http/etag.js";
import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

/** Mount behind `requireSession` and `provideUserServices`. */
export function createPreferencesRouter() {
  const router = Router();

  router.get("/consents", async (_request, response) => {
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).consents.list());
  });

  router.post(
    "/consents",
    validateRequest({ body: RecordConsentSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { body } = getValidatedRequest<{ body: RecordConsent }>(response);
      return { status: 200, body: await getUserServices(response).consents.record(body, context) };
    }),
  );

  router.get("/settings", async (_request, response) => {
    const settings = await getUserServices(response).settings.get();
    response.status(200).set("Cache-Control", "no-store").set("ETag", etagOf(settings)).json(settings);
  });

  router.put(
    "/settings",
    validateRequest({ body: ReplaceSettingsSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { body } = getValidatedRequest<{ body: ReplaceSettings }>(response);
      const settings = await getUserServices(response).settings.replace(body, context);
      return { status: 200, headers: { ETag: etagOf(settings) }, body: settings };
    }),
  );

  router.get("/onboarding", async (_request, response) => {
    const onboarding = await getUserServices(response).onboarding.get();
    response.status(200).set("Cache-Control", "no-store").set("ETag", etagOf(onboarding)).json(onboarding);
  });

  router.patch(
    "/onboarding",
    validateRequest({ body: UpdateOnboardingSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { body } = getValidatedRequest<{ body: UpdateOnboarding }>(response);
      const onboarding = await getUserServices(response).onboarding.update(body, context);
      return { status: 200, headers: { ETag: etagOf(onboarding) }, body: onboarding };
    }),
  );

  return router;
}
