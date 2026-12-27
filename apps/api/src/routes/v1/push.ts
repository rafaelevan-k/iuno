import {
  CreatePushSubscriptionSchema,
  PushSubscriptionParamsSchema,
  ReplaceNotificationSettingsSchema,
  type CreatePushSubscription,
  type ReplaceNotificationSettings,
} from "@iuno/contracts";
import { Router } from "express";

import { etagOf } from "../../http/etag.js";
import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

/** Mount behind `requireSession` and `provideUserServices`. */
export function createPushRouter() {
  const router = Router();

  router.get("/notification-settings", async (_request, response) => {
    const settings = await getUserServices(response).notificationSettings.get();
    response.status(200).set("Cache-Control", "no-store").set("ETag", etagOf(settings)).json(settings);
  });

  router.put(
    "/notification-settings",
    validateRequest({ body: ReplaceNotificationSettingsSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { body } = getValidatedRequest<{ body: ReplaceNotificationSettings }>(response);
      const settings = await getUserServices(response).notificationSettings.replace(body, context);
      return { status: 200, headers: { ETag: etagOf(settings) }, body: settings };
    }),
  );

  router.get("/push-subscriptions", async (_request, response) => {
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).pushSubscriptions.list());
  });

  router.post(
    "/push-subscriptions",
    validateRequest({ body: CreatePushSubscriptionSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { body } = getValidatedRequest<{ body: CreatePushSubscription }>(response);
      return { status: 201, body: await getUserServices(response).pushSubscriptions.create(body, context) };
    }),
  );

  router.delete(
    "/push-subscriptions/:subscriptionId",
    validateRequest({ params: PushSubscriptionParamsSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { params } = getValidatedRequest<{ params: { subscriptionId: string } }>(response);
      await getUserServices(response).pushSubscriptions.remove(params.subscriptionId, context);
      return { status: 204 };
    }),
  );

  return router;
}
