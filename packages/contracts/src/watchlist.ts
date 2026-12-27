import { z } from "zod";

import { InstrumentSchema } from "./instruments.js";
import { createCursorPageSchema, CursorPaginationQuerySchema, UnitPriceSchema } from "./schemas.js";

export const MAX_WATCHLIST_ITEMS = 200;

/** `below` waits for a price to buy at, `above` for one to sell at. */
export const TargetDirectionSchema = z.enum(["below", "above"]);
export type TargetDirection = z.infer<typeof TargetDirectionSchema>;

const targetPriceShape = {
  direction: TargetDirectionSchema,
  unitPrice: UnitPriceSchema.refine((value) => /[1-9]/.test(value), "Target harga harus lebih dari nol."),
};

/** Percent a year. */
const YieldSchema = z.string()
  .regex(/^(0|[1-9]\d{0,2})(\.\d{1,4})?$/, "Tulis persen dengan paling banyak 4 angka desimal.")
  .refine((value) => Number(value) > 0 && Number(value) <= 100, "Target imbal hasil harus lebih dari 0 dan paling banyak 100.");

const watchShape = {
  /** Why the user follows it. */
  reason: z.string().trim().min(3, "Tulis alasanmu, minimal 3 huruf.").max(500),
  note: z.string().trim().min(1).max(2_000).nullable().default(null),
  targetPrice: z.strictObject(targetPriceShape).nullable().default(null),
  /** Kept for the user. No source gives yields yet, so nothing is compared with it. */
  targetYield: YieldSchema.nullable().default(null),
  reviewOn: z.iso.date().nullable().default(null),
};

export const CreateWatchlistItemSchema = z.strictObject({ instrumentId: z.uuid(), ...watchShape });
export type CreateWatchlistItem = z.infer<typeof CreateWatchlistItemSchema>;

/** Replaces everything except the instrument; what is left out is cleared. */
export const ReplaceWatchlistItemSchema = z.strictObject(watchShape);
export type ReplaceWatchlistItem = z.infer<typeof ReplaceWatchlistItemSchema>;

export const AlertTypeSchema = z.enum(["price_target", "stale_price", "review_due"]);
export type AlertType = z.infer<typeof AlertTypeSchema>;

export const WatchlistItemSchema = z.strictObject({
  id: z.uuid(),
  version: z.number().int().positive(),
  instrument: InstrumentSchema,
  reason: z.string(),
  note: z.string().nullable(),
  /** In the units of today: a split after it was set has been taken into account. */
  targetPrice: z.strictObject({
    ...targetPriceShape,
    /** With the latest price, whatever its quality. Null without a price. */
    reached: z.boolean().nullable(),
    /** How far the price has to move to get there, in percent of the price; negative is down. Null without a price. */
    changeNeededPercent: z.string().regex(/^-?\d+(\.\d{1,2})?$/).nullable(),
  }).nullable(),
  targetYield: YieldSchema.nullable(),
  reviewOn: z.iso.date().nullable(),
  /** What is going on now. An alert about a target needs a price of quality `valid`. */
  alerts: z.array(z.strictObject({ type: AlertTypeSchema, since: z.iso.datetime({ offset: true }) })),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type WatchlistItem = z.infer<typeof WatchlistItemSchema>;

/** All of them, the name of the instrument from A to Z. */
export const WatchlistSchema = z.strictObject({ items: z.array(WatchlistItemSchema).max(MAX_WATCHLIST_ITEMS) });
export type Watchlist = z.infer<typeof WatchlistSchema>;

export const WatchlistItemParamsSchema = z.strictObject({ itemId: z.uuid() });

/** An alert of the watchlist, or a decision whose review is due. */
export const NotificationTypeSchema = z.enum([...AlertTypeSchema.options, "decision_review_due"]);
export type NotificationType = z.infer<typeof NotificationTypeSchema>;

export const NotificationSchema = z.strictObject({
  id: z.uuid(),
  type: NotificationTypeSchema,
  title: z.string(),
  message: z.string(),
  /** What it is about. */
  instrumentId: z.uuid().nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  readAt: z.iso.datetime({ offset: true }).nullable(),
});
export type Notification = z.infer<typeof NotificationSchema>;

export const NotificationParamsSchema = z.strictObject({ notificationId: z.uuid() });

export const NotificationQuerySchema = CursorPaginationQuerySchema.extend({ status: z.enum(["all", "unread"]).default("all") });
export type NotificationQuery = z.infer<typeof NotificationQuerySchema>;

const unreadCount = z.number().int().min(0);

/** The newest first. */
export const NotificationPageSchema = createCursorPageSchema(NotificationSchema).extend({ unreadCount });
export type NotificationPage = z.infer<typeof NotificationPageSchema>;

/** Either these ones, or everything up to the newest one that the user has seen. */
export const ReadNotificationsSchema = z.union([
  z.strictObject({ ids: z.array(z.uuid()).min(1).max(100) }),
  z.strictObject({ through: z.iso.datetime({ offset: true }) }),
]);
export type ReadNotifications = z.infer<typeof ReadNotificationsSchema>;

export const UnreadNotificationsSchema = z.strictObject({ unreadCount });
export type UnreadNotifications = z.infer<typeof UnreadNotificationsSchema>;
