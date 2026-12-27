import type { CreateWatchlistItem, ReadNotifications, WatchlistItem } from "@iuno/contracts";
import { queryOptions, useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { nextCursor } from "@/lib/api/client";
import { createWatchlistItem, getNotification, getNotifications, getWatchlist, readNotifications, removeWatchlistItem, replaceWatchlistItem } from "@/lib/api/watchlist";
import { usePageQuery } from "./use-page-query";

const WATCHLIST = ["watchlist"] as const;
const NOTIFICATIONS = ["notifications"] as const;
const NOTIFICATIONS_EVERY_MS = 5 * 60_000;

/** After anything that makes the API check the alerts: a price, a split, or the watchlist itself. */
export function refreshAlerts(queryClient: QueryClient) {
  for (const queryKey of [WATCHLIST, NOTIFICATIONS]) void queryClient.invalidateQueries({ queryKey });
}

export const watchlistQuery = queryOptions({ queryKey: WATCHLIST, queryFn: getWatchlist });
export const useWatchlist = () => usePageQuery(watchlistQuery);

/** One key per intended change: keep it when sending the same change again. */
type Keyed<Input> = Input & { idempotencyKey: string };

const without = (items: WatchlistItem[] | undefined, id: string) => items?.filter((item) => item.id !== id);

/** Adds an instrument, or replaces what was written about it when `item` is there. */
export function useSaveWatch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ item, input: { instrumentId, ...rest }, idempotencyKey }: Keyed<{ item: WatchlistItem | null; input: CreateWatchlistItem }>) =>
      item === null ? createWatchlistItem({ instrumentId, ...rest }, idempotencyKey) : replaceWatchlistItem(item, rest, idempotencyKey),
    onSuccess: (saved) => queryClient.setQueryData<WatchlistItem[]>(WATCHLIST, (items) => items && [...(without(items, saved.id) ?? []), saved]),
    // After a failure too: the version on screen may be outdated.
    onSettled: () => refreshAlerts(queryClient),
  });
}

export function useRemoveWatch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ item, idempotencyKey }: Keyed<{ item: WatchlistItem }>) => removeWatchlistItem(item, idempotencyKey),
    onSuccess: (_nothing, { item }) => queryClient.setQueryData<WatchlistItem[]>(WATCHLIST, (items) => without(items, item.id)),
    onSettled: () => refreshAlerts(queryClient),
  });
}

/** Looks again every few minutes, because the API also finds alerts by itself. */
export const useNotifications = () =>
  useInfiniteQuery({
    queryKey: NOTIFICATIONS,
    queryFn: ({ pageParam }) => getNotifications(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: nextCursor,
    refetchInterval: NOTIFICATIONS_EVERY_MS,
  });

export const useNotification = (id: string) => useQuery({ queryKey: [...NOTIFICATIONS, id], queryFn: () => getNotification(id) });

export function useReadNotifications() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: Keyed<{ input: ReadNotifications }>) => readNotifications(input, idempotencyKey),
    // Waits, so the button stays busy until the panel shows the result.
    onSettled: () => queryClient.invalidateQueries({ queryKey: NOTIFICATIONS }),
  });
}
