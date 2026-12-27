import "fake-indexeddb/auto";
import { InfiniteQueryObserver } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leaveFor } from "@/lib/auth/leave";
import { createQueryClient } from "@/lib/queries/client";
import { goalKeys } from "@/lib/queries/goals";
import { journalKeys } from "@/lib/queries/journal-keys";
import { portfolioKeys, summaryQuery, transactionListQuery } from "@/lib/queries/portfolio";
import { recommendationKeys, recommendationQuery } from "@/lib/queries/recommendations";
import { accountQuery } from "@/lib/queries/session";
import { authHandlers, OWNER } from "@/test/auth-handlers";
import { deposit, moneyMarketFund, subscription, summary } from "@/test/fixtures";
import { goalHandlers, makeGoal } from "@/test/goal-handlers";
import { ledgerHandlers, scenarios } from "@/test/handlers";
import { makeRecommendation, RECOMMENDATION_ID, recommendationHandlers } from "@/test/recommendation-handlers";
import { recordRequests } from "@/test/requests";
import { reviewHandlers } from "@/test/review-handlers";
import { server } from "@/test/server";
import { isKept, loadCopies, replaceCopies } from "./snapshots";
import { claim, forgetEverything, keepDraftOf, readDraftOf, readSnapshot } from "./store";

vi.mock("@/lib/auth/leave", () => ({ leaveFor: vi.fn() }));

const requests = recordRequests();
const ACCOUNT = "8859f13a-4be4-4260-baae-d45f1b1ec37e";
const THEN = new Date("2026-12-24T03:00:00Z");
const visit = () => createQueryClient({ retryDelay: 0 });
const ageOf = (client: ReturnType<typeof visit>, queryKey: readonly unknown[]) => client.getQueryState(queryKey)?.dataUpdatedAt;

function serve() {
  server.use(
    ...ledgerHandlers({ summary, transactions: [subscription, deposit], instruments: [moneyMarketFund] }),
    ...goalHandlers([makeGoal()]).handlers,
    ...recommendationHandlers({ recommendations: [makeRecommendation()] }).handlers,
    ...reviewHandlers([]).handlers,
    ...authHandlers({ signedIn: true }).handlers,
  );
}

beforeEach(async () => {
  await forgetEverything();
  vi.mocked(leaveFor).mockClear();
  serve();
});
afterEach(() => { vi.useRealTimers(); });

/** An earlier visit, while Iuno could be reached. */
async function visitBefore(load: (client: ReturnType<typeof visit>) => Promise<unknown>) {
  vi.useFakeTimers({ toFake: ["Date"], now: THEN });
  const client = visit();
  await client.fetchQuery(accountQuery);
  await load(client);
  // The answer is there before it is stored.
  await readSnapshot("");
  vi.useRealTimers();
}

describe("without a connection", () => {
  it.each([["the connection is gone", scenarios.offline], ["the database is down", scenarios.unavailable], ["only the proxy answers", () => [http.all("*/v1/*", () => new HttpResponse("Bad gateway", { status: 502 }))]]])("shows the last answer with its own age when %s", async (_name, handlers) => {
    await visitBefore((client) => client.fetchQuery(summaryQuery));
    server.use(...handlers());
    const client = visit();
    expect(await client.fetchQuery(summaryQuery)).toEqual(summary);
    expect(client.getQueryState(summaryQuery.queryKey)).toMatchObject({ status: "success", error: null, dataUpdatedAt: THEN.getTime() });
  });

  it("also knows who is signed in", async () => {
    await visitBefore(async () => undefined);
    server.use(http.get("*/api/auth/get-session", () => HttpResponse.error()));
    expect(await visit().fetchQuery(accountQuery)).toMatchObject({ name: OWNER.name });
  });

  it("asks once, and does not let the user wait for more attempts", async () => {
    await visitBefore((client) => client.fetchQuery(summaryQuery));
    server.use(...scenarios.offline());
    requests.loaded.length = 0;
    await visit().fetchQuery(summaryQuery);
    expect(requests.loaded).toHaveLength(1);
  });

  it("fails as before when there is no answer to show", async () => {
    server.use(...scenarios.offline());
    await expect(visit().fetchQuery(summaryQuery)).rejects.toMatchObject({ code: "NETWORK" });
  });

  it("keeps what is on screen, which can be newer than what is stored", async () => {
    await visitBefore((client) => client.fetchQuery(summaryQuery));
    const client = visit();
    await client.fetchQuery(summaryQuery);
    const newer = { ...summary, cashBalance: "1" };
    client.setQueryData(summaryQuery.queryKey, newer);
    const at = ageOf(client, summaryQuery.queryKey)!;
    server.use(...scenarios.offline());
    for (let round = 0; round < 2; round += 1) {
      await client.refetchQueries({ queryKey: summaryQuery.queryKey });
      expect(ageOf(client, summaryQuery.queryKey)).toBe(at);
      expect(client.getQueryData(summaryQuery.queryKey)).toEqual(newer);
    }
    expect(at).toBeGreaterThan(THEN.getTime());
  });

  it("keeps the first page of the transactions, and says that the next one cannot be loaded", async () => {
    const many = Array.from({ length: 60 }, (_, index) => ({ ...deposit, id: `00000000-0000-4000-8000-0000000005${String(index).padStart(2, "0")}` }));
    server.use(...ledgerHandlers({ summary, transactions: many, instruments: [] }));
    const list = transactionListQuery({ status: "active" });
    await visitBefore((client) => client.fetchInfiniteQuery({ ...list, pages: 2 }));
    server.use(...scenarios.offline());
    const client = visit();
    const { pages } = await client.fetchInfiniteQuery(list);
    expect(pages.map(({ items }) => items.length)).toEqual([25]);
    const next = await new InfiniteQueryObserver(client, list).fetchNextPage();
    expect(next).toMatchObject({ isFetchNextPageError: true, error: { code: "NETWORK" } });
    expect(next.data?.pages).toHaveLength(1);
  });
});

describe("an answer that explains itself", () => {
  it("is never replaced by a copy", async () => {
    await visitBefore((client) => client.fetchQuery(summaryQuery));
    server.use(...scenarios.broken());
    await expect(visit().fetchQuery(summaryQuery)).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });

  it("that the session is over removes the copies before leaving, but no draft", async () => {
    await visitBefore((client) => client.fetchQuery(summaryQuery));
    await keepDraftOf(ACCOUNT, "new", "text");
    server.use(...scenarios.unauthenticated());
    await expect(visit().fetchQuery(summaryQuery)).rejects.toMatchObject({ code: "AUTHENTICATION_REQUIRED" });
    await vi.waitFor(() => expect(leaveFor).toHaveBeenCalledOnce());
    expect(await readSnapshot(JSON.stringify(summaryQuery.queryKey))).toBeNull();
    expect(await readDraftOf(ACCOUNT, "new")).toBe("text");
  });
});

it("stores only what is on the list", () => {
  expect([
    journalKeys.one("1"), ["journal", "list", {}], ["assistant", "threads"], ["settings"], ["reviews", "list", "due"], ["behavior", "signals"], ["notifications"],
    portfolioKeys.transactions({ status: "active", search: "gaji" }), portfolioKeys.transactions({ status: "all" }), portfolioKeys.transaction("1"), portfolioKeys.summaryAt("2026-01-01T00:00:00Z"), goalKeys.archived,
    recommendationKeys.job("1"), recommendationKeys.history("HOLD"),
  ].filter(isKept)).toEqual([]);
  expect([portfolioKeys.summary(), portfolioKeys.transactions({ status: "active" }), portfolioKeys.performance("all"), goalKeys.list, recommendationKeys.latest, recommendationKeys.history(undefined), recommendationKeys.one("1"), recommendationKeys.decisions("1")].map(isKept)).not.toContain(false);
});

describe("in the background", () => {
  it("loads what the page did not, up to the last recommendation itself, and nothing twice", async () => {
    const client = visit();
    await client.fetchQuery(accountQuery);
    await client.fetchQuery(summaryQuery);
    await loadCopies(client, new AbortController().signal);
    expect(new Set(requests.loaded).size).toBe(requests.loaded.length);
    server.use(...scenarios.offline());
    const next = visit();
    expect(await next.fetchQuery(recommendationQuery(RECOMMENDATION_ID))).toMatchObject({ id: RECOMMENDATION_ID });
    expect(await readSnapshot(JSON.stringify(goalKeys.list))).not.toBeNull();
    expect(await readSnapshot(JSON.stringify(portfolioKeys.transactions({ status: "active" })))).not.toBeNull();
  });

  it("goes on when one part cannot be loaded, and stops when asked", async () => {
    server.use(http.get("*/v1/goals", () => HttpResponse.json({}, { status: 400 })));
    const client = visit();
    await client.fetchQuery(accountQuery);
    await loadCopies(client, new AbortController().signal);
    expect(client.getQueryData(recommendationKeys.latest)).toMatchObject({ id: RECOMMENDATION_ID });

    requests.loaded.length = 0;
    await loadCopies(visit(), AbortSignal.abort());
    expect(requests.loaded).toEqual([]);
  });
});

describe("once Iuno can be reached again", () => {
  it("replaces copies and what failed, and leaves the rest alone", async () => {
    await visitBefore((client) => client.fetchQuery(summaryQuery));
    const client = visit();
    client.setQueryData(goalKeys.list, [makeGoal()]);
    server.use(...scenarios.offline());
    await client.fetchQuery(summaryQuery);
    serve();
    await replaceCopies(client);
    expect(client.getQueryData(summaryQuery.queryKey)).toBeUndefined(); // Nobody looks at it.
    expect(client.getQueryData(goalKeys.list)).toHaveLength(1);
  });

  it("asks for the start of a list that was read from this device", async () => {
    const list = transactionListQuery({ status: "active" });
    await visitBefore((client) => client.fetchInfiniteQuery(list));
    server.use(...scenarios.offline());
    const client = visit();
    await client.fetchInfiniteQuery(list);
    serve();
    requests.loaded.length = 0;
    await client.refetchQueries({ queryKey: list.queryKey });
    expect(requests.loaded.map((address) => new URL(address, "http://localhost").searchParams.get("cursor"))).toEqual([null]);
    expect(ageOf(client, list.queryKey)).toBeGreaterThan(THEN.getTime());
  });

  it("does not ask all the time for a part that stays behind", async () => {
    await visitBefore((client) => client.fetchQuery(summaryQuery));
    server.use(...scenarios.offline());
    const client = visit();
    await client.fetchQuery(summaryQuery);
    await replaceCopies(client, 30_000);
    expect(client.getQueryData(summaryQuery.queryKey)).toEqual(summary);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 31_000 });
    await replaceCopies(client, 30_000);
    expect(client.getQueryData(summaryQuery.queryKey)).toBeUndefined();
  });
});

it("does not mix up accounts: what the one before left is gone after signing in", async () => {
  await visitBefore((client) => client.fetchQuery(summaryQuery));
  await claim("someone-else");
  server.use(...scenarios.offline());
  await expect(visit().fetchQuery(summaryQuery)).rejects.toMatchObject({ code: "NETWORK" });
});
