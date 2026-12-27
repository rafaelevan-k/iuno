import { z } from "zod";

import { NotificationTypeSchema } from "./watchlist.js";

/** A time of day in Jakarta. */
const TimeOfDaySchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Use a time such as 22:00");

export const ReplaceNotificationSettingsSchema = z.strictObject({
  /** Which types also reach the devices. In the app all of them are always listed. */
  push: z.record(NotificationTypeSchema, z.boolean()),
  /** What comes in these hours waits until they are over. Null for never. */
  quietHours: z.strictObject({ start: TimeOfDaySchema, end: TimeOfDaySchema })
    .refine(({ start, end }) => start !== end, { path: ["end"], message: "Jam selesai harus berbeda dari jam mulai." })
    .nullable(),
});
export type ReplaceNotificationSettings = z.infer<typeof ReplaceNotificationSettingsSchema>;

export const NotificationSettingsSchema = ReplaceNotificationSettingsSchema.extend({
  /** 0 while nothing was changed: every type is off. */
  version: z.number().int().min(0),
  updatedAt: z.iso.datetime({ offset: true }).nullable(),
});
export type NotificationSettings = z.infer<typeof NotificationSettingsSchema>;

/**
 * The push services of Chrome, Firefox, Safari, and Edge. The server sends
 * requests to this address, so it must not be possible to name one inside its own
 * network. Nothing fits between the host and its slash, so no port or password.
 */
const PUSH_SERVICE = /^https:\/\/(?:fcm\.googleapis\.com|(?:[a-z0-9-]+\.)+(?:push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com))\/[\x21-\x7e]+$/;

/** Of exactly this many bytes. */
const bytes = (count: number) => z.string().regex(new RegExp(`^[A-Za-z0-9_-]{${Math.ceil(count * 4 / 3)}}$`), "Must be base64url without padding");

/** What `PushSubscription.toJSON()` gives in the browser, without its expiration time. */
export const CreatePushSubscriptionSchema = z.strictObject({
  endpoint: z.string().max(2_000).regex(PUSH_SERVICE, "Browser ini memakai layanan notifikasi yang belum didukung Iuno."),
  keys: z.strictObject({ p256dh: bytes(65), auth: bytes(16) }),
});
export type CreatePushSubscription = z.infer<typeof CreatePushSubscriptionSchema>;

export const PushSubscriptionSchema = z.strictObject({
  id: z.uuid(),
  /** Tells a browser which one is its own. */
  endpoint: z.string(),
  createdAt: z.iso.datetime({ offset: true }),
  lastSentAt: z.iso.datetime({ offset: true }).nullable(),
});
export type PushSubscription = z.infer<typeof PushSubscriptionSchema>;

export const PushSubscriptionListSchema = z.strictObject({
  /** For `applicationServerKey`. Null while the server has no key, so nothing can be sent. */
  publicKey: z.string().nullable(),
  items: z.array(PushSubscriptionSchema),
});
export type PushSubscriptionList = z.infer<typeof PushSubscriptionListSchema>;

export const PushSubscriptionParamsSchema = z.strictObject({ subscriptionId: z.uuid() });

/**
 * All that is ever sent to a device. The device has the sentences for each
 * category itself, so there is no field that could hold an amount, a product, or
 * an advice.
 */
export const PushMessageSchema = z.strictObject({ category: NotificationTypeSchema, notificationId: z.uuid() });
export type PushMessage = z.infer<typeof PushMessageSchema>;
