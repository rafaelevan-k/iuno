import "fake-indexeddb/auto";
import { act, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast, Toaster } from "@/components/ui/toast";
import { leaveFor } from "@/lib/auth/leave";
import { reportAnswer, reportNoAnswer } from "@/lib/offline/connection";
import { countUnsent } from "@/lib/offline/queue";
import { synchronize } from "@/lib/queries/changes";
import { createQueryClient } from "@/lib/queries/client";
import { usePortfolioSummary } from "@/lib/queries/portfolio";
import { scenarios } from "@/test/handlers";
import { depositOf, leaveChange, prepareDevice } from "@/test/queue";
import { renderPage } from "@/test/render";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import { batchHandler, refuseBatch, syncServer } from "@/test/sync-server";
import { Synchronizer } from "./synchronizer";

vi.mock("@/lib/auth/leave");
const requests = recordRequests();
const batches = () => requests.sent.filter(({ path }) => path === "/api/v1/sync/batch").length;
const leaveDeposit = () => leaveChange({ entity: "transaction", data: depositOf("1000") });
const realTimeout = setTimeout;
/** With the time stopped, everything that is not a timer gets to run in between. */
async function pass(seconds: number) {
  for (let second = 0; second < seconds; second += 1) {
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    await act(() => new Promise((resolve) => realTimeout(resolve, 5)));
  }
}
/** On a busy computer an answer may need more steps than the clock says. */
async function passUntil(isDone: () => boolean) {
  for (let second = 0; second < 60 && !isDone(); second += 1) await pass(1);
  expect(isDone()).toBe(true);
}
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 100)));

function Cash() { return <p>{usePortfolioSummary().data ? "Kas dimuat" : "Memuat"}</p>; }
async function open() {
  const view = renderPage(<><Synchronizer /><Cash /><Toaster /></>);
  await screen.findByText("Kas dimuat");
  return view;
}
const summaries = () => requests.loaded.filter((path) => path === "/api/v1/portfolio/summary").length;

beforeEach(async () => {
  vi.mocked(leaveFor).mockClear();
  await prepareDevice();
});
afterEach(() => {
  vi.useRealTimers();
  act(() => { toast.dismiss(); reportAnswer(); });
});

describe("sends what waits", () => {
  it("when Iuno is opened, and loads what depends on it again", async () => {
    await leaveDeposit();
    await leaveDeposit();
    await open();
    expect(await screen.findByText("2 perubahan terkirim")).toBeVisible();
    expect(requests.changes).toHaveLength(2);
    expect(await countUnsent()).toBe(0);
    await waitFor(() => expect(summaries()).toBe(2));
  });

  it("once Iuno can be reached again, and says nothing when nothing waits", async () => {
    await open();
    await settle();
    act(reportNoAnswer);
    await leaveDeposit();
    await act(() => new Promise((resolve) => setTimeout(resolve, 2_500)));
    expect(batches()).toBe(0);
    act(reportAnswer);
    expect(await screen.findByText("1 perubahan terkirim")).toBeVisible();
    act(() => { toast.dismiss(); reportNoAnswer(); });
    await waitFor(() => expect(screen.queryByText("1 perubahan terkirim")).toBeNull());
    act(reportAnswer);
    await settle();
    expect(batches()).toBe(1);
    expect(screen.queryByText(/perubahan terkirim/)).toBeNull();
  });

  it("and shows what the server has when that was changed somewhere else", async () => {
    server.use(batchHandler(({ id, entityId }) => ({ id, status: "conflict", entityId })));
    await leaveDeposit();
    await open();
    await waitFor(() => expect(summaries()).toBe(2));
    // Asking about it again brings nothing new.
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    await waitFor(() => expect(batches()).toBe(2));
    await settle();
    expect(summaries()).toBe(2);
  });

  it("when the user comes back to it", async () => {
    server.use(refuseBatch(() => HttpResponse.error()));
    await leaveDeposit();
    await open();
    await waitFor(() => expect(batches()).toBe(1));
    server.use(syncServer().handler);
    await settle();
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(await screen.findByText("1 perubahan terkirim")).toBeVisible();
  });

  it("again when the server was busy, but not before it is due", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const api = syncServer();
    let busy = true;
    api.fate = () => busy ? "busy" : "answered";
    server.use(api.handler);
    await leaveDeposit();
    renderPage(<><Synchronizer /><Toaster /></>);
    await passUntil(() => batches() === 1);
    await pass(1);
    busy = false;
    await pass(20);
    expect(batches()).toBe(1);
    await passUntil(() => screen.queryByText("1 perubahan terkirim") !== null);
    expect(batches()).toBe(2);
  });

  it("as soon as the user comes back to it", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get");
    const change = (state: DocumentVisibilityState) => act(async () => { visibility.mockReturnValue(state); document.dispatchEvent(new Event("visibilitychange")); });
    server.use(refuseBatch(() => HttpResponse.error()));
    await leaveDeposit();
    renderPage(<Synchronizer />);
    await waitFor(() => expect(batches()).toBe(1));
    await settle();
    await change("hidden");
    await settle();
    expect(batches()).toBe(1);
    await change("visible");
    // Long before the next try would be due.
    await waitFor(() => expect(batches()).toBe(2), { timeout: 1_500 });
    visibility.mockRestore();
  });

  it("with growing pauses while only the sending does not get through", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    server.use(refuseBatch(() => HttpResponse.error()));
    await leaveDeposit();
    renderPage(<Synchronizer />);
    await passUntil(() => batches() === 1);
    // After 4, 8, and 16 seconds; the next one is only due after another 32.
    await passUntil(() => batches() === 4);
    await pass(20);
    expect(batches()).toBe(4);
  });

  it("not on the sign-in of someone whose session is over, and keeps it for later", async () => {
    await leaveDeposit();
    server.use(http.get("*/api/auth/get-session", () => HttpResponse.json(null)), ...scenarios.unauthenticated());
    renderPage(<Synchronizer />);
    await waitFor(() => expect(leaveFor).toHaveBeenCalled());
    await settle();
    expect(batches()).toBe(0);
    expect(await countUnsent()).toBe(1);
  });
});

it("leads to the sign-in page when the session ends, and keeps what waits", async () => {
  await leaveDeposit();
  let signedIn = true;
  const session = { user: { id: "8859f13a-4be4-4260-baae-d45f1b1ec37e", name: "Pemilik", email: "owner@example.com", emailVerified: false, createdAt: "2026-12-22T03:00:00.000Z", updatedAt: "2026-12-22T03:00:00.000Z" } };
  server.use(
    http.get("*/api/auth/get-session", () => HttpResponse.json(signedIn ? { ...session, session: { id: "1", userId: session.user.id, token: "x", expiresAt: "2027-01-01T00:00:00.000Z", createdAt: "2026-12-22T03:00:00.000Z", updatedAt: "2026-12-22T03:00:00.000Z" } } : null)),
    refuseBatch(() => { signedIn = false; return HttpResponse.json({ code: "AUTHENTICATION_REQUIRED" }, { status: 401 }); }),
  );
  await open();
  await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^\/login\?.*expired=1/)));
  expect(await countUnsent()).toBe(1);
});

it("notices what another tab sent", async () => {
  await open();
  await settle();
  act(reportNoAnswer);
  await leaveDeposit();
  await settle();
  expect(summaries()).toBe(1);
  await act(() => synchronize(createQueryClient()));
  await waitFor(() => expect(summaries()).toBe(2));
});
