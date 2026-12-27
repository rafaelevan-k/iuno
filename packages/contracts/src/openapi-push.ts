import type { ZodType } from "zod";

import {
  CreatePushSubscriptionSchema,
  NotificationSettingsSchema,
  PushMessageSchema,
  PushSubscriptionListSchema,
  PushSubscriptionSchema,
  ReplaceNotificationSettingsSchema,
} from "./push.js";

const jsonOf = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
const problem = { $ref: "#/components/responses/Problem" };
const validationProblem = { $ref: "#/components/responses/ValidationProblem" };
const conflictProblem = { $ref: "#/components/responses/ConflictProblem" };
const idempotencyKey = { $ref: "#/components/parameters/IdempotencyKey" };
const headers = { ETag: { $ref: "#/components/headers/ETag" } };

export const pushSchemas: Record<string, ZodType> = {
  NotificationSettings: NotificationSettingsSchema,
  ReplaceNotificationSettings: ReplaceNotificationSettingsSchema,
  CreatePushSubscription: CreatePushSubscriptionSchema,
  PushSubscription: PushSubscriptionSchema,
  PushSubscriptionList: PushSubscriptionListSchema,
  PushMessage: PushMessageSchema,
};

export const pushPaths = {
  "/v1/notification-settings": {
    get: {
      operationId: "getNotificationSettings",
      summary: "Get which notifications reach the devices, and the quiet hours; version 0 has every type off",
      responses: { "200": { description: "NotificationSettings", headers, content: jsonOf("NotificationSettings") }, default: problem },
    },
    put: {
      operationId: "replaceNotificationSettings",
      summary: "Choose which notifications reach the devices, and the quiet hours",
      parameters: [idempotencyKey, { $ref: "#/components/parameters/IfMatch" }],
      requestBody: { required: true, content: jsonOf("ReplaceNotificationSettings") },
      responses: { "200": { description: "NotificationSettings", headers, content: jsonOf("NotificationSettings") }, "400": validationProblem, "409": conflictProblem, "412": { $ref: "#/components/responses/PreconditionProblem" }, default: problem },
    },
  },
  "/v1/push-subscriptions": {
    get: {
      operationId: "listPushSubscriptions",
      summary: "List the browsers that receive notifications, and the key to subscribe with",
      responses: { "200": { description: "PushSubscriptionList", content: jsonOf("PushSubscriptionList") }, default: problem },
    },
    post: {
      operationId: "createPushSubscription",
      summary: "Let this browser receive notifications",
      description: "Doing it again for the same endpoint replaces its keys and keeps its ID. A device receives a `PushMessage`: a category and an ID, never what the notification says. An endpoint that no longer exists is removed by itself.",
      parameters: [idempotencyKey],
      requestBody: { required: true, content: jsonOf("CreatePushSubscription") },
      responses: { "201": { description: "PushSubscription", content: jsonOf("PushSubscription") }, "400": validationProblem, "409": conflictProblem, "503": problem, default: problem },
    },
  },
  "/v1/push-subscriptions/{subscriptionId}": {
    parameters: [{ name: "subscriptionId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
    delete: {
      operationId: "deletePushSubscription",
      summary: "Stop sending notifications to a browser",
      parameters: [idempotencyKey],
      responses: { "204": { description: "No longer sent" }, "400": validationProblem, "409": conflictProblem, default: problem },
    },
  },
};
