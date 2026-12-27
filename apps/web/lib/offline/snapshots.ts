import { hashKey, useQueryClient, type Query, type QueryClient, type QueryFunctionContext, type QueryKey } from "@tanstack/react-query";
import { useCallback, useSyncExternalStore } from "react";
import { NO_FILTERS } from "@/features/portfolio/transaction-filters";
import { isUnreachable } from "@/lib/api/client";
import { baselineQuery } from "@/lib/queries/financial-baseline";
import { goalsQuery } from "@/lib/queries/goals";
import { instrumentsQuery } from "@/lib/queries/instruments";
import { onboardingQuery } from "@/lib/queries/onboarding";
import { contributionsQuery, FIRST_PERIOD, followingQuery, performanceQuery, portfolioKeys, summaryQuery, transactionListQuery } from "@/lib/queries/portfolio";
import { decisionsQuery, latestRecommendationQuery, recommendationHistoryQuery, recommendationKeys, recommendationQuery } from "@/lib/queries/recommendations";
import { decisionQualityQuery } from "@/lib/queries/reviews";
import { riskAssessmentQuery } from "@/lib/queries/risk-profile";
import { checkService } from "@/lib/queries/service";
import { accountQuery, sessionKeys } from "@/lib/queries/session";
import { watchlistQuery } from "@/lib/queries/watchlist";
import { claim, keepSnapshot, readSnapshot } from "./storage";

/**
 * What the user can still read without a connection: the Dashboard, the
 * holdings, the latest transactions, the goals, and the last recommendation.
 * This is a list on purpose: nothing else is ever stored, such as the journal,
 * conversations, or a search.
 */
const ALWAYS: readonly ((client: QueryClient) => Promise<unknown>)[] = [
  (client) => client.ensureQueryData(summaryQuery),
  (client) => client.ensureQueryData(goalsQuery),
  (client) => client.ensureInfiniteQueryData(transactionListQuery(NO_FILTERS)),
  (client) => client.ensureQueryData(instrumentsQuery),
  async (client) => {
    const latest = await client.ensureQueryData(latestRecommendationQuery);
    if (latest) await Promise.all([client.ensureQueryData(recommendationQuery(latest.id)), client.ensureQueryData(decisionsQuery(latest.id)), client.ensureQueryData(followingQuery(latest.id))]);
  },
  (client) => client.ensureInfiniteQueryData(recommendationHistoryQuery()),
  (client) => client.ensureQueryData(performanceQuery(FIRST_PERIOD)),
  (client) => client.ensureQueryData(contributionsQuery),
  (client) => client.ensureQueryData(baselineQuery),
  (client) => client.ensureQueryData(riskAssessmentQuery),
  (client) => client.ensureQueryData(watchlistQuery),
  (client) => client.ensureQueryData(decisionQualityQuery),
];

/** Who is signed in, whether the profile is complete, and what a form can choose from. Pages need these, but they are not what the user came to read. */
const AROUND = new Set([accountQuery, onboardingQuery, instrumentsQuery].map(({ queryKey }) => hashKey(queryKey)));
const EXACTLY = new Set([
  ...AROUND,
  ...[summaryQuery, goalsQuery, transactionListQuery(NO_FILTERS), latestRecommendationQuery, recommendationHistoryQuery(), contributionsQuery, baselineQuery, riskAssessmentQuery, watchlistQuery, decisionQualityQuery].map(({ queryKey }) => hashKey(queryKey)),
]);
/** Of these, what was opened: a period of the chart, and a recommendation with what was decided and bought. */
const OPENED: readonly QueryKey[] = [portfolioKeys.performances, recommendationKeys.ones, recommendationKeys.decisionsOfAll, portfolioKeys.followings];

export const isKept = (queryKey: QueryKey) =>
  EXACTLY.has(hashKey(queryKey)) || OPENED.some((start) => start.every((part, index) => part === queryKey[index]));

type Pages = { pages: unknown[]; pageParams: unknown[] };
const isPages = (data: unknown): data is Pages => typeof data === "object" && data !== null && "pages" in data && "pageParams" in data;
/** Of a list, the first page. */
const partToKeep = (data: unknown) => isPages(data) ? { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) } : data;
/** A stored `undefined` comes back as null, and with that as its place in the list the page would be asked for in vain. */
const asKept = (data: unknown, { options }: Query) => isPages(data) ? { ...data, pageParams: [(options as { initialPageParam?: unknown }).initialPageParam] } : data;

/** The queries that show a copy: when it was made, and when Iuno was last asked for something newer. */
const copies = new WeakMap<object, { savedAt: number; askedAt: number }>();
const isCopy = (query: Query) => copies.has(query);

/**
 * Between every query and the network. Keeps the answer, or answers with the
 * last one when Iuno cannot be reached. An answer that explains itself, such
 * as "not found" or "sign in", is never replaced.
 */
export async function withSnapshot<Data>(ask: (context: QueryFunctionContext) => Data | Promise<Data>, context: QueryFunctionContext, query: Query): Promise<Data> {
  // The next page of a list was asked for with a button, which says what is wrong.
  if (!isKept(query.queryKey) || query.state.fetchMeta?.fetchMore) return ask(context);
  try {
    const data = await ask(context);
    copies.delete(query);
    if (query.queryHash === hashKey(sessionKeys.account)) void claim((data as { id: string }).id);
    void keepSnapshot(query.queryHash, partToKeep(data));
    return data;
  } catch (error) {
    if (!isUnreachable(error)) throw error;
    // What is on screen can be newer than what is stored, and never older.
    const { data, dataUpdatedAt } = query.state;
    const copy = data === undefined ? await readSnapshot(query.queryHash) : { data, savedAt: dataUpdatedAt };
    if (copy === null) throw error;
    copies.set(query, { savedAt: copy.savedAt, askedAt: Date.now() });
    checkService(context.client);
    return (data === undefined ? asKept(copy.data, query) : copy.data) as Data;
  }
}

/** A copy is as old as when it was made, not as new as when it was read. Goes in the query cache, for every success. */
export function showAge(query: Query<unknown, unknown>) {
  const copy = copies.get(query);
  if (copy !== undefined) query.setState({ dataUpdatedAt: copy.savedAt });
}

/** Asks again for whatever is a copy, or could not be loaded at all, unless that was tried less than `restMs` ago. */
export function replaceCopies(client: QueryClient, restMs = 0) {
  const isBehind = (query: Query) => {
    const askedAt = copies.get(query)?.askedAt ?? (isUnreachable(query.state.error) ? query.state.errorUpdatedAt : undefined);
    return askedAt !== undefined && Date.now() - askedAt >= restMs;
  };
  client.removeQueries({ type: "inactive", predicate: isBehind });
  return client.invalidateQueries({ predicate: isBehind }, { cancelRefetch: false });
}

/** Loads what is not there yet, one at a time, so it does not get in the way of the page. */
export async function loadCopies(client: QueryClient, signal: AbortSignal) {
  for (const load of ALWAYS) {
    if (signal.aborted) return;
    // It is only for later. A page that needs it says what is wrong.
    await load(client).catch(() => undefined);
  }
}

export type DataAge = { from: number; to: number; isCopy: boolean; isUpdating: boolean };

/** How old the data is that the page shows, of what can be read without a connection. Null when it shows none. */
export function useDataAge(): DataAge | null {
  const cache = useQueryClient().getQueryCache();
  const subscribe = useCallback((listener: () => void) => cache.subscribe(listener), [cache]);
  // As text, so that it only changes when the age does.
  const age = useSyncExternalStore(subscribe, () => {
    const shown = cache.getAll().filter((query) => query.isActive() && query.state.data !== undefined && isKept(query.queryKey) && !AROUND.has(query.queryHash));
    const times = shown.map((query) => query.state.dataUpdatedAt);
    return shown.length === 0 ? "" : JSON.stringify({ from: Math.min(...times), to: Math.max(...times), isCopy: shown.some(isCopy), isUpdating: shown.some((query) => isCopy(query) && query.state.fetchStatus === "fetching") } satisfies DataAge);
  }, () => "");
  return age === "" ? null : JSON.parse(age) as DataAge;
}
