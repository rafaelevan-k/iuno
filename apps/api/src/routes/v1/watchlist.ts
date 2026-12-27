import {
  CreateWatchlistItemSchema,
  NotificationParamsSchema,
  NotificationQuerySchema,
  ReadNotificationsSchema,
  ReplaceWatchlistItemSchema,
  WatchlistItemParamsSchema,
  type CreateWatchlistItem,
  type NotificationQuery,
  type ReadNotifications,
  type ReplaceWatchlistItem,
} from "@iuno/contracts";
import { Router } from "express";

import { etagOf } from "../../http/etag.js";
import { idempotentMutation } from "../../http/idempotency.js";
import { getUserServices } from "../../http/user-services.js";
import { getValidatedRequest, validateRequest } from "../../http/validation.js";

type Params = { params: { itemId: string } };

/** Mount behind `requireSession` and `provideUserServices`. */
export function createWatchlistRouter() {
  const router = Router();

  router.get("/watchlist", async (_request, response) => {
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).watchlist.list());
  });

  router.get("/watchlist/:itemId", validateRequest({ params: WatchlistItemParamsSchema }), async (_request, response) => {
    const { params } = getValidatedRequest<Params>(response);
    const item = await getUserServices(response).watchlist.get(params.itemId);
    response.status(200).set("Cache-Control", "no-store").set("ETag", etagOf(item)).json(item);
  });

  router.post(
    "/watchlist",
    validateRequest({ body: CreateWatchlistItemSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { body } = getValidatedRequest<{ body: CreateWatchlistItem }>(response);
      const item = await getUserServices(response).watchlist.create(body, context);
      return { status: 201, headers: { ETag: etagOf(item), Location: `/v1/watchlist/${item.id}` }, body: item };
    }),
  );

  router.put(
    "/watchlist/:itemId",
    validateRequest({ params: WatchlistItemParamsSchema, body: ReplaceWatchlistItemSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { params, body } = getValidatedRequest<Params & { body: ReplaceWatchlistItem }>(response);
      const item = await getUserServices(response).watchlist.replace(params.itemId, body, context);
      return { status: 200, headers: { ETag: etagOf(item) }, body: item };
    }),
  );

  router.delete(
    "/watchlist/:itemId",
    validateRequest({ params: WatchlistItemParamsSchema }),
    idempotentMutation(async (_request, response, context) => {
      const { params } = getValidatedRequest<Params>(response);
      await getUserServices(response).watchlist.remove(params.itemId, context);
      return { status: 204 };
    }),
  );

  router.get("/notifications", validateRequest({ query: NotificationQuerySchema }), async (_request, response) => {
    const { query } = getValidatedRequest<{ query: NotificationQuery }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).notifications.list(query));
  });

  router.get("/notifications/:notificationId", validateRequest({ params: NotificationParamsSchema }), async (_request, response) => {
    const { params } = getValidatedRequest<{ params: { notificationId: string } }>(response);
    response.status(200).set("Cache-Control", "no-store").json(await getUserServices(response).notifications.get(params.notificationId));
  });

  router.post(
    "/notifications/read",
    validateRequest({ body: ReadNotificationsSchema }),
    idempotentMutation(async (_request, response) => {
      const { body } = getValidatedRequest<{ body: ReadNotifications }>(response);
      return { status: 200, body: await getUserServices(response).notifications.markRead(body) };
    }),
  );

  return router;
}
