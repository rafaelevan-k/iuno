import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { EarlyRequests } from "@/components/early-requests";
import { DASHBOARD_FIRST, earlyRequests, forgetEarly, takeEarly } from "@/lib/api/early";
import { createQueryClient } from "@/lib/queries/client";
import { takeEarlyAnswers } from "@/lib/queries/early";
import { refreshLedger } from "@/lib/queries/portfolio";
import { authHandlers } from "@/test/auth-handlers";
import { contributions, moneyMarketFund, summary } from "@/test/fixtures";
import { goalHandlers, makeGoal } from "@/test/goal-handlers";
import { ledgerHandlers, scenarios } from "@/test/handlers";
import { onboardingHandlers } from "@/test/onboarding-handlers";
import { recordRequests } from "@/test/requests";
import { server } from "@/test/server";
import Dashboard from "./dashboard";

vi.mock("@/components/charts/time-chart", () => ({ default: () => null }));
// Only the top of the page is about the first answers.
vi.mock("./parts", () => ({ default: () => null }));

const requests = recordRequests();
afterEach(forgetEarly);

/** What the browser does with the script in the HTML. */
const runScript = () => new Function(earlyRequests(DASHBOARD_FIRST))();
const serve = () => server.use(
  ...authHandlers({ signedIn: true }).handlers,
  ...goalHandlers([makeGoal()]).handlers,
  ...onboardingHandlers({ completed: true }).handlers,
  ...ledgerHandlers({ summary, contributions, transactions: [], instruments: [moneyMarketFund] }),
);
const page = (client = createQueryClient({ retryDelay: 0 })) => <QueryClientProvider client={client}><EarlyRequests /><Dashboard /></QueryClientProvider>;
const visit = () => {
  const client = createQueryClient({ retryDelay: 0 });
  takeEarlyAnswers(client);
  return { client, ...render(page(client)) };
};
const settled = () => waitFor(() => expect(screen.queryAllByRole("status")).toEqual([]));

it("asks for exactly what the top of the Dashboard shows, and nothing twice", async () => {
  serve();
  runScript();
  await waitFor(() => expect(requests.loaded).toHaveLength(DASHBOARD_FIRST.length));
  const { client } = visit();
  await settled();
  expect(screen.getByRole("region", { name: "Nilai portofolio" })).toHaveTextContent(/Rp\s512\.500/);
  expect(requests.loaded.toSorted()).toEqual(DASHBOARD_FIRST.map((path) => `/api${path}`).toSorted());
  // Whoever asks again wants to know what is true by then.
  await act(() => client.refetchQueries());
  expect(requests.loaded).toHaveLength(2 * DASHBOARD_FIRST.length);
});

it("treats an early answer that fails like any other", async () => {
  serve();
  server.use(...scenarios.offline());
  runScript();
  visit();
  expect(await screen.findByText("Nilai portofolio belum dapat dimuat")).toBeVisible();
});

it("forgets what was asked before a change", async () => {
  serve();
  runScript();
  await refreshLedger(createQueryClient());
  expect(takeEarly("/v1/portfolio/summary")).toBeUndefined();
});

it("is in the HTML from the server only, which the page matches even when the answers are there first", async () => {
  serve();
  const container = document.createElement("div");
  container.innerHTML = renderToString(page());
  expect(container.querySelector("script")?.textContent).toBe(earlyRequests(DASHBOARD_FIRST));
  runScript();
  const client = createQueryClient({ retryDelay: 0 });
  takeEarlyAnswers(client);
  await waitFor(() => expect(client.isFetching()).toBe(0));
  const onRecoverableError = vi.fn();
  const root = await act(async () => hydrateRoot(container, page(client), { onRecoverableError }));
  expect(container).toHaveTextContent(/Rp\s512\.500/);
  expect(container.querySelector("script")).toBeNull();
  expect(onRecoverableError).not.toHaveBeenCalled();
  act(() => root.unmount());
});
