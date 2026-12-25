import type { CreatePortfolioTransaction, PerformancePeriod, PortfolioTransaction } from "@iuno/contracts";
import { infiniteQueryOptions, keepPreviousData, queryOptions, useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { TransactionFilters } from "@/features/portfolio/transaction-filters";
import { IunoApiError } from "@/lib/api/client";
import {
  createPortfolioTransaction,
  getPortfolioContributions,
  getPortfolioPerformance,
  getPortfolioSummary,
  getPortfolioTransaction,
  getPortfolioTransactions,
  replacePortfolioTransaction,
  voidPortfolioTransaction,
} from "@/lib/api/portfolio";
import { goalKeys } from "./goals";
import { instrumentKeys } from "./instruments";
import { scenarioKeys } from "./scenarios";

export const portfolioKeys = {
  all: ["portfolio"] as const,
  summary: () => [...portfolioKeys.all, "summary"] as const,
  summaryAt: (asOf: string | undefined) => [...portfolioKeys.all, "summary-at", asOf] as const,
  performances: ["portfolio", "performance"] as const,
  performance: (period: PerformancePeriod) => [...portfolioKeys.performances, period] as const,
  contributions: () => [...portfolioKeys.all, "contributions"] as const,
  recent: (limit: number, instrumentId: string | undefined) => [...portfolioKeys.all, "recent", limit, instrumentId] as const,
  transactions: (filters: TransactionFilters) => [...portfolioKeys.all, "transactions", filters] as const,
  transaction: (id: string) => [...portfolioKeys.all, "transaction", id] as const,
  followings: ["portfolio", "following"] as const,
  following: (recommendationId: string) => [...portfolioKeys.followings, recommendationId] as const,
};

export const summaryQuery = queryOptions({ queryKey: portfolioKeys.summary(), queryFn: () => getPortfolioSummary() });
export const usePortfolioSummary = () => useQuery(summaryQuery);
/** At a moment in the past, or now without one. */
export const usePortfolioSummaryAt = (asOf: string | undefined, enabled: boolean) => useQuery({ queryKey: portfolioKeys.summaryAt(asOf), queryFn: () => getPortfolioSummary(asOf), enabled });
/** What the charts show until the user picks another period. */
export const FIRST_PERIOD: PerformancePeriod = "3m";
export const performanceQuery = (period: PerformancePeriod) => queryOptions({ queryKey: portfolioKeys.performance(period), queryFn: () => getPortfolioPerformance(period) });
export const usePortfolioPerformance = (period: PerformancePeriod) => useQuery({ ...performanceQuery(period), placeholderData: keepPreviousData });
export const contributionsQuery = queryOptions({ queryKey: portfolioKeys.contributions(), queryFn: getPortfolioContributions });
export const usePortfolioContributions = () => useQuery(contributionsQuery);
/** Of every instrument, or only of one. */
export const useRecentTransactions = (limit: number, instrumentId?: string) =>
  useQuery({ queryKey: portfolioKeys.recent(limit, instrumentId), queryFn: () => getPortfolioTransactions({ limit, instrumentId }) });

const PAGE_SIZE = 25;

export const transactionListQuery = (filters: TransactionFilters) =>
  infiniteQueryOptions({
    queryKey: portfolioKeys.transactions(filters),
    queryFn: ({ pageParam }) => getPortfolioTransactions({ ...filters, limit: PAGE_SIZE, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: ({ pageInfo }) => pageInfo.nextCursor ?? undefined,
  });
export const useTransactionList = (filters: TransactionFilters) => useInfiniteQuery({ ...transactionListQuery(filters), placeholderData: keepPreviousData });

/** What was recorded as following this recommendation, the newest first. */
export const followingQuery = (recommendationId: string) =>
  queryOptions({ queryKey: portfolioKeys.following(recommendationId), queryFn: async () => (await getPortfolioTransactions({ recommendationId, limit: 100 })).items });
export const useTransactionsFollowing = (recommendationId: string) => useQuery(followingQuery(recommendationId));

/** One transaction with what happened to it. */
export const useTransaction = (id: string) => useQuery({ queryKey: portfolioKeys.transaction(id), queryFn: () => getPortfolioTransaction(id) });

/** The progress of a goal and a simulation are calculated from the ledger. */
export function refreshLedger(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: portfolioKeys.all });
  void queryClient.invalidateQueries({ queryKey: goalKeys.all });
  void queryClient.invalidateQueries({ queryKey: scenarioKeys.results });
}

/** The ledger on screen is behind, or the change may have been saved after all. */
export function ledgerMayDiffer(error: unknown) {
  return error instanceof IunoApiError && ([404, 409, 412].includes(error.status) || error.code === "TIMEOUT" || error.code === "INVALID_RESPONSE");
}

/** One key per intended change: keep it when sending the same change again. */
type Keyed = { idempotencyKey: string };

/** Records a transaction, or corrects `editing`. */
export function useSaveTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ editing, input, idempotencyKey }: Keyed & { editing: PortfolioTransaction | null; input: CreatePortfolioTransaction }) =>
      editing === null ? createPortfolioTransaction(input, idempotencyKey) : replacePortfolioTransaction(editing, input, idempotencyKey),
    onSuccess: (_saved, { input }) => {
      refreshLedger(queryClient);
      if (input.instrument) void queryClient.invalidateQueries({ queryKey: instrumentKeys.all });
    },
    onError: (error) => { if (ledgerMayDiffer(error)) refreshLedger(queryClient); },
  });
}

export function useVoidTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ entry, idempotencyKey }: Keyed & { entry: PortfolioTransaction }) => voidPortfolioTransaction(entry, idempotencyKey),
    onSuccess: () => refreshLedger(queryClient),
    onError: (error) => { if (ledgerMayDiffer(error)) refreshLedger(queryClient); },
  });
}
