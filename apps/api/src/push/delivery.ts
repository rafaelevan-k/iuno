import { NotificationTypeSchema } from "@iuno/contracts";
import { JobRepository, NotificationRepository, NotificationSettingsRepository, PUSH_NOTIFICATION, PushSubscriptionRepository, type IunoDatabase } from "@iuno/db";
import { quietUntil } from "@iuno/domain/notifications";

import type { SendPush } from "./sender.js";
import { toNotificationSettings } from "./settings.js";

export type PushWork = {
  notificationId: string;
  /** Only this browser, because the others have it already. */
  subscriptionId?: string | undefined;
};

type Context = { userId: string; traceId: string; send: SendPush; signal?: AbortSignal; now?: Date };

/**
 * Tells the browsers of the user that there is a notification. What the user
 * wants is looked up now, not when the notification was made, because it may have
 * changed while this waited.
 */
export async function pushNotification(db: IunoDatabase, { notificationId, subscriptionId }: PushWork, { userId, traceId, send, signal, now = new Date() }: Context): Promise<void> {
  const notification = await new NotificationRepository(db, userId).get(notificationId);
  if (notification === undefined || notification.readAt !== null) return;
  const category = NotificationTypeSchema.parse(notification.type);
  const settings = toNotificationSettings(await new NotificationSettingsRepository(db, userId).get());
  if (!settings.push[category]) return;

  const later = (work: PushWork, dedupeKey: string, delayMs = 0) =>
    new JobRepository(db).enqueue({ type: PUSH_NOTIFICATION, payload: { ...work }, userId, dedupeKey, delayMs, maxAttempts: 5, traceId });
  const quietEnd = quietUntil(now, settings.quietHours);
  if (quietEnd !== null) {
    await later({ notificationId, subscriptionId }, `${notificationId} ${subscriptionId ?? "all"} ${quietEnd.toISOString()}`, quietEnd.getTime() - now.getTime());
    return;
  }

  const subscriptions = new PushSubscriptionRepository(db, userId);
  const deliver = async (subscription: Awaited<ReturnType<typeof subscriptions.list>>[number]) => {
    if (await send(subscription, { category, notificationId }, signal) === "sent") await subscriptions.markSent(subscription.id);
    else await subscriptions.remove(subscription.id, { traceId, actorType: "system" });
  };
  const known = await subscriptions.list();
  if (subscriptionId !== undefined) {
    const subscription = known.find(({ id }) => id === subscriptionId);
    if (subscription !== undefined) await deliver(subscription);
    return;
  }
  // One browser that cannot be reached must not make the others hear it twice, so it gets a job of its own.
  for (const subscription of known) {
    if (signal?.aborted) return;
    try {
      await deliver(subscription);
    } catch {
      await later({ notificationId, subscriptionId: subscription.id }, `${notificationId} ${subscription.id}`);
    }
  }
}
