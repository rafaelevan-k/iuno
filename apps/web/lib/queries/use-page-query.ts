import { useQuery, type DefaultError, type QueryKey, type UseQueryOptions, type UseQueryResult } from "@tanstack/react-query";
import { useHydrated } from "@/lib/use-hydrated";

const NOTHING_YET = {
  data: undefined, error: null, status: "pending", fetchStatus: "fetching", failureCount: 0, failureReason: null,
  isPending: true, isLoading: true, isInitialLoading: true, isFetching: true, isEnabled: true, isStale: true,
  isSuccess: false, isError: false, isLoadingError: false, isRefetchError: false, isRefetching: false, isPaused: false, isPlaceholderData: false, isFetched: false, isFetchedAfterMount: false,
};

/**
 * `useQuery` for what can be here before React takes over the HTML from the
 * server: what the layout loads too, and everything on the Dashboard. The HTML
 * knows nothing yet, and the page has to match it for a moment.
 */
export function usePageQuery<Answer, Data = Answer, Key extends QueryKey = QueryKey>(options: UseQueryOptions<Answer, DefaultError, Data, Key>): UseQueryResult<Data> {
  const query = useQuery(options);
  return useHydrated() ? query : NOTHING_YET as unknown as UseQueryResult<Data>;
}
