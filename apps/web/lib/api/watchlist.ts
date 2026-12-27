import {
  NotificationPageSchema,
  NotificationSchema,
  UnreadNotificationsSchema,
  WatchlistItemSchema,
  WatchlistSchema,
  type CreateWatchlistItem,
  type ReadNotifications,
  type ReplaceWatchlistItem,
  type WatchlistItem,
} from "@iuno/contracts";
import { apiRequest, mutationHeaders, pagePath } from "./client";

const WATCHLIST = "/v1/watchlist";
const NOTIFICATIONS = "/v1/notifications";

export const getWatchlist = async (): Promise<WatchlistItem[]> => (await apiRequest(WATCHLIST, WatchlistSchema)).items;

export const createWatchlistItem = (input: CreateWatchlistItem, idempotencyKey: string) =>
  apiRequest(WATCHLIST, WatchlistItemSchema, { method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(input) });

export const replaceWatchlistItem = ({ id, version }: WatchlistItem, input: ReplaceWatchlistItem, idempotencyKey: string) =>
  apiRequest(`${WATCHLIST}/${id}`, WatchlistItemSchema, { method: "PUT", headers: mutationHeaders(idempotencyKey, version), body: JSON.stringify(input) });

export const removeWatchlistItem = ({ id, version }: WatchlistItem, idempotencyKey: string) =>
  apiRequest<void>(`${WATCHLIST}/${id}`, null, { method: "DELETE", headers: mutationHeaders(idempotencyKey, version) });

export const getNotifications = (cursor: string | null) => apiRequest(pagePath(NOTIFICATIONS, { cursor, limit: 10 }), NotificationPageSchema);

export const getNotification = (id: string) => apiRequest(`${NOTIFICATIONS}/${id}`, NotificationSchema);

export const readNotifications = (input: ReadNotifications, idempotencyKey: string) =>
  apiRequest(`${NOTIFICATIONS}/read`, UnreadNotificationsSchema, { method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(input) });
