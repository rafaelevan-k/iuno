import type { ZodType } from "zod";

import {
  CreateWatchlistItemSchema,
  NotificationPageSchema,
  NotificationSchema,
  ReadNotificationsSchema,
  ReplaceWatchlistItemSchema,
  UnreadNotificationsSchema,
  WatchlistItemSchema,
  WatchlistSchema,
} from "./watchlist.js";

const jsonOf = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
const problem = { $ref: "#/components/responses/Problem" };
const validationProblem = { $ref: "#/components/responses/ValidationProblem" };
const conflictProblem = { $ref: "#/components/responses/ConflictProblem" };
const preconditionProblem = { $ref: "#/components/responses/PreconditionProblem" };
const idempotencyKey = { $ref: "#/components/parameters/IdempotencyKey" };
const ifMatch = { $ref: "#/components/parameters/IfMatch" };
const headers = { ETag: { $ref: "#/components/headers/ETag" } };
const itemId = { name: "itemId", in: "path", required: true, schema: { type: "string", format: "uuid" } };

export const watchlistSchemas: Record<string, ZodType> = {
  CreateWatchlistItem: CreateWatchlistItemSchema,
  ReplaceWatchlistItem: ReplaceWatchlistItemSchema,
  WatchlistItem: WatchlistItemSchema,
  Watchlist: WatchlistSchema,
  Notification: NotificationSchema,
  NotificationPage: NotificationPageSchema,
  ReadNotifications: ReadNotificationsSchema,
  UnreadNotifications: UnreadNotificationsSchema,
};

export const watchlistPaths = {
  "/v1/watchlist": {
    get: {
      operationId: "listWatchlist",
      summary: "List every watched instrument with its target, latest price, and active alerts",
      responses: { "200": { description: "Watchlist", content: jsonOf("Watchlist") }, default: problem },
    },
    post: {
      operationId: "createWatchlistItem",
      summary: "Watch an instrument",
      description: "An instrument can be watched once. Alerts are checked at once and after every new price.",
      parameters: [idempotencyKey],
      requestBody: { required: true, content: jsonOf("CreateWatchlistItem") },
      responses: { "201": { description: "Instrument watched", headers, content: jsonOf("WatchlistItem") }, "400": validationProblem, "409": conflictProblem, default: problem },
    },
  },
  "/v1/watchlist/{itemId}": {
    parameters: [itemId],
    get: {
      operationId: "getWatchlistItem",
      summary: "Get one watched instrument",
      responses: { "200": { description: "Watched instrument", headers, content: jsonOf("WatchlistItem") }, "400": validationProblem, "404": problem, default: problem },
    },
    put: {
      operationId: "replaceWatchlistItem",
      summary: "Change the reason, note, targets, or review date",
      parameters: [idempotencyKey, ifMatch],
      requestBody: { required: true, content: jsonOf("ReplaceWatchlistItem") },
      responses: { "200": { description: "Changed", headers, content: jsonOf("WatchlistItem") }, "400": validationProblem, "404": problem, "409": conflictProblem, "412": preconditionProblem, default: problem },
    },
    delete: {
      operationId: "deleteWatchlistItem",
      summary: "Stop watching an instrument",
      parameters: [idempotencyKey, ifMatch],
      responses: { "204": { description: "No longer watched" }, "400": validationProblem, "404": problem, "409": conflictProblem, "412": preconditionProblem, default: problem },
    },
  },
  "/v1/notifications": {
    get: {
      operationId: "listNotifications",
      summary: "List notifications, the newest first",
      description: "`unreadCount` counts all of them, not only this page. The same alert is told at most once in seven days.",
      parameters: [
        { name: "status", in: "query", schema: { type: "string", enum: ["all", "unread"], default: "all" } },
        { $ref: "#/components/parameters/Cursor" },
        { $ref: "#/components/parameters/Limit" },
      ],
      responses: { "200": { description: "Notifications", content: jsonOf("NotificationPage") }, "400": validationProblem, default: problem },
    },
  },
  "/v1/notifications/{notificationId}": {
    parameters: [{ name: "notificationId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
    get: {
      operationId: "getNotification",
      summary: "Get one notification, for a device that only knows its ID",
      responses: { "200": { description: "Notification", content: jsonOf("Notification") }, "400": validationProblem, "404": problem, default: problem },
    },
  },
  "/v1/notifications/read": {
    post: {
      operationId: "readNotifications",
      summary: "Mark notifications as read",
      parameters: [idempotencyKey],
      requestBody: { required: true, content: jsonOf("ReadNotifications") },
      responses: { "200": { description: "How many are still unread", content: jsonOf("UnreadNotifications") }, "400": validationProblem, default: problem },
    },
  },
};
