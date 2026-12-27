import {
  NotificationSettingsSchema,
  PushSubscriptionListSchema,
  PushSubscriptionSchema,
  type CreatePushSubscription,
  type NotificationSettings,
  type ReplaceNotificationSettings,
} from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

const SETTINGS = "/v1/notification-settings";
const SUBSCRIPTIONS = "/v1/push-subscriptions";

export const getNotificationSettings = () => apiRequest(SETTINGS, NotificationSettingsSchema);

/** Unless they were changed since `version`. */
export const saveNotificationSettings = ({ version }: NotificationSettings, input: ReplaceNotificationSettings, idempotencyKey: string) =>
  apiRequest(SETTINGS, NotificationSettingsSchema, { method: "PUT", headers: mutationHeaders(idempotencyKey, version), body: JSON.stringify(input) });

export const getPushSubscriptions = () => apiRequest(SUBSCRIPTIONS, PushSubscriptionListSchema);

export const addPushSubscription = (input: CreatePushSubscription, idempotencyKey: string) =>
  apiRequest(SUBSCRIPTIONS, PushSubscriptionSchema, { method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(input) });

export const removePushSubscription = (id: string, idempotencyKey: string) =>
  apiRequest<void>(`${SUBSCRIPTIONS}/${id}`, null, { method: "DELETE", headers: mutationHeaders(idempotencyKey) });
