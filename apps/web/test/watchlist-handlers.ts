import {
  CreateWatchlistItemSchema,
  NotificationPageSchema,
  NotificationSchema,
  PROBLEM_CODES,
  ReadNotificationsSchema,
  ReplaceWatchlistItemSchema,
  WatchlistItemSchema,
  WatchlistSchema,
  type CreateWatchlistItem,
  type Instrument,
  type Notification,
  type ReplaceWatchlistItem,
  type WatchlistItem,
} from "@iuno/contracts";
import { http, HttpResponse, type HttpHandler } from "msw";
import { fixture } from "./fixtures";
import { problem, readMutation, rejectMissingKey } from "./problems";

/** As the API answers. The distance to a target and the alerts are calculated there, so a test has to say them. */
export const makeWatched = (instrument: Instrument, overrides: Partial<WatchlistItem> = {}): WatchlistItem => fixture(WatchlistItemSchema, {
  id: crypto.randomUUID(), version: 1, instrument, reason: "Menunggu harga turun", note: null, targetPrice: null, targetYield: null, reviewOn: null, alerts: [],
  createdAt: "2026-12-01T03:00:00.000Z", updatedAt: "2026-12-01T03:00:00.000Z", ...overrides,
});

export const makeNotification = (overrides: Partial<Notification> = {}): Notification => fixture(NotificationSchema, {
  id: crypto.randomUUID(), type: "price_target", title: "Target harga tercapai", message: "Harga Bank Contoh Rp8.900 pada 22 Desember 2026. Targetmu Rp9.000 atau kurang.",
  instrumentId: null, createdAt: "2026-12-22T10:00:00.000Z", readAt: null, ...overrides,
});

/** Instruments that can be watched, what is watched already, and the notifications, newest first. */
export function watchlistHandlers({ instruments = [], items = [], notifications = [] }: { instruments?: Instrument[]; items?: WatchlistItem[]; notifications?: Notification[] } = {}) {
  const state = { items: [...items], notifications: [...notifications] };

  const write = (item: WatchlistItem, { targetPrice, ...input }: ReplaceWatchlistItem): WatchlistItem =>
    fixture(WatchlistItemSchema, { ...item, ...input, targetPrice: targetPrice && { ...targetPrice, reached: false, changeNeededPercent: "-5" } });
  function current(request: Request, id: unknown): WatchlistItem | Response {
    const item = state.items.find((candidate) => candidate.id === id);
    if (!item) return problem(request, 404, PROBLEM_CODES.resourceNotFound, "Instrumen ini tidak ada di watchlist.");
    return request.headers.get("If-Match") === `"${item.version}"` ? item : problem(request, 412, PROBLEM_CODES.preconditionFailed, "Data ini sudah diubah dari tempat lain.");
  }

  const handlers: HttpHandler[] = [
    http.get("*/v1/watchlist", () => HttpResponse.json(fixture(WatchlistSchema, { items: state.items }))),
    http.post("*/v1/watchlist", async ({ request }) => {
      const input = await readMutation<CreateWatchlistItem>(request, CreateWatchlistItemSchema);
      if (input instanceof Response) return input;
      const { instrumentId, ...rest } = input;
      const instrument = instruments.find(({ id }) => id === instrumentId)!;
      if (state.items.some((item) => item.instrument.id === instrumentId)) return problem(request, 409, PROBLEM_CODES.portfolioConflict, `${instrument.name} sudah ada di watchlist.`);
      const created = write(makeWatched(instrument), rest);
      state.items.push(created);
      return HttpResponse.json(created, { status: 201 });
    }),
    http.put("*/v1/watchlist/:id", async ({ request, params }) => {
      const input = await readMutation<ReplaceWatchlistItem>(request, ReplaceWatchlistItemSchema);
      if (input instanceof Response) return input;
      const item = current(request, params.id);
      if (item instanceof Response) return item;
      const changed = write({ ...item, version: item.version + 1 }, input);
      state.items = state.items.map((candidate) => candidate.id === changed.id ? changed : candidate);
      return HttpResponse.json(changed);
    }),
    http.delete("*/v1/watchlist/:id", ({ request, params }) => {
      const item = rejectMissingKey(request) ?? current(request, params.id);
      if (item instanceof Response) return item;
      state.items = state.items.filter(({ id }) => id !== item.id);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get("*/v1/notifications", ({ request }) => {
      const query = new URL(request.url).searchParams;
      const start = Number(query.get("cursor") ?? 0);
      const end = start + Number(query.get("limit"));
      const hasNextPage = end < state.notifications.length;
      return HttpResponse.json(fixture(NotificationPageSchema, {
        items: state.notifications.slice(start, end),
        pageInfo: { hasNextPage, nextCursor: hasNextPage ? String(end) : null },
        unreadCount: state.notifications.filter(({ readAt }) => readAt === null).length,
      }));
    }),
    http.get("*/v1/notifications/:id", ({ request, params }) => {
      const notification = state.notifications.find(({ id }) => id === params.id);
      return notification ? HttpResponse.json(notification) : problem(request, 404, PROBLEM_CODES.resourceNotFound, "Notifikasi ini tidak ditemukan.");
    }),
    http.post("*/v1/notifications/read", async ({ request }) => {
      const input = await readMutation(request, ReadNotificationsSchema);
      if (input instanceof Response) return input;
      const chosen = ({ id, createdAt }: Notification) => "ids" in input ? input.ids.includes(id) : createdAt <= input.through;
      state.notifications = state.notifications.map((item) => item.readAt === null && chosen(item) ? { ...item, readAt: "2026-12-23T03:00:00.000Z" } : item);
      return HttpResponse.json({ unreadCount: state.notifications.filter(({ readAt }) => readAt === null).length });
    }),
  ];
  return { state, handlers };
}
