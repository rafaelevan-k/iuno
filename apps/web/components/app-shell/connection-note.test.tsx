import "fake-indexeddb/auto";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reportAnswer } from "@/lib/offline/connection";
import { claim, forgetEverything, readSnapshot } from "@/lib/offline/store";
import { summaryQuery, usePortfolioSummary } from "@/lib/queries/portfolio";
import { useServiceStatus } from "@/lib/queries/service";
import { useAccount } from "@/lib/queries/session";
import { useGoals } from "@/lib/queries/goals";
import { useInstruments } from "@/lib/queries/instruments";
import { authHandlers } from "@/test/auth-handlers";
import { expectNoAxeViolations } from "@/test/axe";
import { moneyMarketFund, summary } from "@/test/fixtures";
import { goalHandlers, makeGoal } from "@/test/goal-handlers";
import { ledgerHandlers, scenarios } from "@/test/handlers";
import { ACCOUNT, depositOf, leaveChange } from "@/test/queue";
import { renderPage } from "@/test/render";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import { ConnectionNote } from "./connection-note";

const requests = recordRequests();
const THEN = new Date("2026-12-24T03:00:00Z");

function serve() {
  server.resetHandlers(
    ...authHandlers({ signedIn: true }).handlers,
    ...ledgerHandlers({ summary, transactions: [], instruments: [moneyMarketFund] }),
    ...goalHandlers([makeGoal()]).handlers,
    http.get("*/v1/ready", () => HttpResponse.json({ status: "ready", checks: { database: "up" } })),
  );
}
const goOffline = () => server.resetHandlers(...scenarios.offline(), http.all("*/api/auth/*", () => HttpResponse.error()));

/** A page with an amount, inside the frame that says how things are. */
function Page() {
  useAccount();
  const { data, error } = usePortfolioSummary();
  return <><ConnectionNote /><h1>Ringkasan</h1><p>{data ? `Kas ${data.cashBalance}` : error ? "Gagal" : "Memuat"}</p></>;
}
function Goals() { return <p>{useGoals().data?.length} tujuan</p>; }

async function visitThen() {
  vi.useFakeTimers({ toFake: ["Date"], now: THEN });
  const view = renderPage(<Page />);
  await screen.findByText(`Kas ${summary.cashBalance}`);
  await waitFor(async () => expect(await readSnapshot(JSON.stringify(summaryQuery.queryKey))).not.toBeNull());
  view.unmount();
  vi.useRealTimers();
}
const note = () => screen.getByRole("status");

beforeEach(async () => {
  window.history.replaceState(null, "", "/dashboard");
  await forgetEverything();
  serve();
});
afterEach(() => { vi.useRealTimers(); act(reportAnswer); });

it("is silent while everything works", async () => {
  renderPage(<Page />);
  await screen.findByText(`Kas ${summary.cashBalance}`);
  expect(note()).toBeEmptyDOMElement();
});

it("tells how old the data is, and brings it up to date as soon as Iuno answers", async () => {
  await visitThen();
  goOffline();
  const { container } = renderPage(<Page />);
  expect(await screen.findByText(`Kas ${summary.cashBalance}`)).toBeVisible();
  await waitFor(() => expect(note()).toHaveTextContent(/Iuno belum bisa dihubungi\. Ini data per 24 Des 2026, 10\.00 WIB\./));
  await expectNoAxeViolations(container);

  serve();
  server.use(...ledgerHandlers({ summary: { ...summary, cashBalance: "999" }, transactions: [], instruments: [] }));
  await userEvent.click(screen.getByRole("button", { name: "Coba lagi" }));
  expect(await screen.findByText("Kas 999")).toBeVisible();
  await waitFor(() => expect(note()).toBeEmptyDOMElement());
});

it("tells the span when parts were stored at different moments", async () => {
  await visitThen();
  const { unmount } = renderPage(<><Page /><Goals /></>);
  await screen.findByText("1 tujuan");
  await waitFor(async () => expect(await readSnapshot("[\"goals\",\"list\"]")).not.toBeNull());
  unmount();
  goOffline();
  // The amount is from now, so take an older one again.
  await visitedAmount();
  renderPage(<><Page /><Goals /></>);
  await waitFor(() => expect(note()).toHaveTextContent(/Ini data yang tersimpan antara 24 Des 2026, 10\.00 WIB dan /));
});

/** Puts the amount of the earlier visit back. */
async function visitedAmount() {
  const { keepSnapshot } = await import("@/lib/offline/store");
  vi.useFakeTimers({ toFake: ["Date"], now: THEN });
  await keepSnapshot(JSON.stringify(summaryQuery.queryKey), summary);
  vi.useRealTimers();
}

it("does not count what a form can choose from as data that the page shows", async () => {
  await visitThen();
  goOffline();
  // The service worker can answer this one, which makes it look new.
  server.use(http.get("*/v1/portfolio/summary", () => HttpResponse.error()), ...ledgerHandlers({ summary, transactions: [], instruments: [moneyMarketFund] }));
  function Picker() { return <p>{useInstruments().data?.length} pilihan</p>; }
  renderPage(<><Page /><Picker /></>);
  await screen.findByText("1 pilihan");
  await waitFor(() => expect(note()).toHaveTextContent(/Ini data per 24 Des 2026, 10\.00 WIB\./));
});

it("says what can be read on a page that has nothing to show", async () => {
  goOffline();
  renderPage(<Page />);
  await waitFor(() => expect(note()).toHaveTextContent("Ringkasan, Portofolio, Tujuan, dan rekomendasi terakhirmu tetap bisa dibaca."));
});

it("notices by itself when the browser loses or finds its network", async () => {
  renderPage(<Page />);
  await screen.findByText(`Kas ${summary.cashBalance}`);
  goOffline();
  act(() => { window.dispatchEvent(new Event("offline")); });
  await waitFor(() => expect(note()).toHaveTextContent("Iuno belum bisa dihubungi."));
  serve();
  act(() => { window.dispatchEvent(new Event("online")); });
  await waitFor(() => expect(note()).toBeEmptyDOMElement());
});

it("asks again every few seconds until there is an answer, and not more often", async () => {
  goOffline();
  // Not `setImmediate`: the storage runs on it, and what it was doing would never end once the real timers are back.
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  const { queryClient } = renderPage(<Page />);
  // What the page itself asks for has to be over first, and each failure asks once whether Iuno is there.
  await screen.findByText("Gagal");
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  expect(note()).toHaveTextContent("Iuno belum bisa dihubungi.");
  requests.loaded.length = 0;
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(requests.loaded.filter((path) => path.endsWith("/v1/ready"))).toHaveLength(2);
  serve();
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  await waitFor(() => expect(note()).toBeEmptyDOMElement());
  expect(await screen.findByText(`Kas ${summary.cashBalance}`)).toBeVisible();
});

describe("when only one part fails", () => {
  const failSummary = () => server.use(http.get("*/v1/portfolio/summary", () => HttpResponse.error()));

  it("says so without claiming that Iuno is gone, and does not keep asking", async () => {
    await visitThen();
    failSummary();
    renderPage(<Page />);
    await waitFor(() => expect(note()).toHaveTextContent(/Sebagian data belum bisa diperbarui\. Ini data per 24 Des 2026/));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(requests.loaded.filter((path) => path.includes("summary")).length).toBeLessThanOrEqual(3);
    serve();
    await userEvent.click(screen.getByRole("button", { name: "Coba lagi" }));
    await waitFor(() => expect(note()).toBeEmptyDOMElement());
  });
});

it("only counts as gone when the service itself does not answer", async () => {
  server.use(http.get("*/v1/goals", () => HttpResponse.error()));
  function Status() { return <p>{useServiceStatus().isSuccess ? "Tersambung" : "?"}</p>; }
  renderPage(<><Page /><Status /><Goals /></>);
  await screen.findByText("Tersambung");
  await screen.findByText(`Kas ${summary.cashBalance}`);
  expect(note()).toBeEmptyDOMElement();
});

describe("changes that wait on this device", () => {
  beforeEach(() => claim(ACCOUNT));
  const leaveDeposit = (...outcome: Parameters<typeof leaveChange> extends [unknown, ...infer Rest] ? Rest : never) => leaveChange({ entity: "transaction", data: depositOf("1000") }, ...outcome);

  it("are counted, with the way to them, also without a connection", async () => {
    await leaveDeposit();
    await leaveDeposit();
    const { container } = renderPage(<Page />);
    await waitFor(() => expect(note()).toHaveTextContent(/^2 perubahan sedang dikirim\. Lihat$/));
    expect(screen.getByRole("link", { name: "Lihat" })).toHaveAttribute("href", "/sync");
    // Nothing on the page is old, so there is nothing to load again.
    expect(screen.queryByRole("button", { name: "Coba lagi" })).toBeNull();
    await expectNoAxeViolations(container);
    goOffline();
    act(() => { window.dispatchEvent(new Event("offline")); });
    await waitFor(() => expect(note()).toHaveTextContent(/Iuno belum bisa dihubungi\..*2 perubahan menunggu dikirim\./));
    expect(screen.getByRole("button", { name: "Coba lagi" })).toBeVisible();
  });

  it.each([["were refused", { code: "PORTFOLIO_CONFLICT" }], ["need a choice", "conflict"]] as const)("come first when they %s", async (_case, outcome) => {
    await leaveDeposit();
    await leaveDeposit(outcome);
    renderPage(<Page />);
    await waitFor(() => expect(note()).toHaveTextContent("1 perubahan perlu kamu periksa."));
  });

  it("are not repeated above the page that lists them", async () => {
    window.history.replaceState(null, "", "/sync");
    await leaveDeposit();
    renderPage(<Page />);
    await screen.findByText(`Kas ${summary.cashBalance}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(note()).toBeEmptyDOMElement();
  });
});
