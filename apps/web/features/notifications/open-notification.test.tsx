import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, expect, it, vi } from "vitest";
import { leaveFor } from "@/lib/auth/leave";
import { safeNext } from "@/lib/auth/redirect";
import { expectNoAxeViolations } from "@/test/axe";
import { scenarios } from "@/test/handlers";
import { renderPage } from "@/test/render";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import { makeNotification, watchlistHandlers } from "@/test/watchlist-handlers";
import { OpenNotification } from "./open-notification";

vi.mock("@/lib/auth/leave");
const instrumentId = "00000000-0000-4000-8000-000000000301";
const requests = recordRequests();
beforeEach(() => vi.mocked(leaveFor).mockClear());

function open(notification = makeNotification({ instrumentId }), exists = true) {
  const { handlers } = watchlistHandlers({ notifications: exists ? [notification] : [] });
  server.use(...handlers);
  window.history.replaceState(null, "", `/notifications/${notification.id}`);
  return { notification, ...renderPage(<OpenNotification id={notification.id} />) };
}
const address = () => window.location.pathname + window.location.search;

it("goes on to what the notification is about, and marks it as read", async () => {
  const { notification } = open();
  await waitFor(() => expect(address()).toBe(`/explore/${instrumentId}`));
  await waitFor(() => expect(requests.sent.map(({ path, body }) => ({ path, body }))).toEqual([{ path: "/api/v1/notifications/read", body: { ids: [notification.id] } }]));
});

it.each([
  [makeNotification({ type: "decision_review_due", instrumentId }), "/behavior?tab=reviews"],
  [makeNotification({ type: "stale_price", instrumentId: null }), "/explore?tab=watchlist"],
])("finds the page for each kind", async (notification, page) => {
  open(notification);
  await waitFor(() => expect(address()).toBe(page));
});

it("does not mark it again", async () => {
  open(makeNotification({ instrumentId, readAt: "2026-12-22T11:00:00.000Z" }));
  await waitFor(() => expect(address()).toBe(`/explore/${instrumentId}`));
  expect(requests.sent).toEqual([]);
});

it("comes back here after signing in when the session has ended", async () => {
  server.use(...scenarios.unauthenticated());
  const id = "00000000-0000-4000-8000-000000000001";
  window.history.replaceState(null, "", `/notifications/${id}`);
  server.use(http.get("*/v1/notifications/:id", () => HttpResponse.json({ type: "urn:iuno:problem:authentication_required", title: "AUTHENTICATION_REQUIRED", status: 401, detail: "Sign in.", instance: "/", code: "AUTHENTICATION_REQUIRED" }, { status: 401 })));
  renderPage(<OpenNotification id={id} />);
  await waitFor(() => expect(leaveFor).toHaveBeenCalled());
  const login = new URL(vi.mocked(leaveFor).mock.calls[0]![0], "https://iuno.test");
  expect([login.pathname, safeNext(login.searchParams.get("next"))]).toEqual(["/login", `/notifications/${id}`]);
});

it("says so when it is gone, or belongs to another account", async () => {
  const { container } = open(undefined, false);
  expect(await screen.findByRole("heading", { level: 1, name: "Notifikasi ini sudah tidak ada" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Buka Ringkasan" })).toHaveAttribute("href", "/dashboard");
  await expectNoAxeViolations(container);
});

it("can be tried again", async () => {
  let isDown = true;
  const notification = makeNotification({ instrumentId });
  const { handlers } = watchlistHandlers({ notifications: [notification] });
  server.use(http.get("*/v1/notifications/:id", () => isDown ? HttpResponse.error() : undefined), ...handlers);
  renderPage(<OpenNotification id={notification.id} />);
  expect(await screen.findByRole("heading", { level: 1, name: "Notifikasi belum dapat dibuka" })).toBeVisible();
  isDown = false;
  await userEvent.click(screen.getByRole("button", { name: "Coba lagi" }));
  await waitFor(() => expect(address()).toBe(`/explore/${instrumentId}`));
});
