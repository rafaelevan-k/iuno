import type { CreateInstrument, Instrument, UpdateInstrument } from "@iuno/contracts";
import { keepPreviousData, queryOptions, useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toQuery, type CatalogFilters } from "@/features/explore/catalog-filters";
import { compareInstruments, createInstrument, getInstrument, getInstrumentPage, getInstruments, updateInstrument } from "@/lib/api/instruments";
import { portfolioKeys } from "./portfolio";
import { refreshAlerts } from "./watchlist";

export const instrumentKeys = {
  all: ["instruments"] as const,
  active: () => [...instrumentKeys.all, "active"] as const,
  detail: (id: string) => [...instrumentKeys.all, "detail", id] as const,
  comparison: (ids: readonly string[]) => [...instrumentKeys.all, "comparison", ids] as const,
  catalog: (filters: CatalogFilters) => [...instrumentKeys.all, "catalog", filters] as const,
};

/** Every active instrument, for pickers. */
export const instrumentsQuery = queryOptions({ queryKey: instrumentKeys.active(), queryFn: getInstruments });
export const useInstruments = () => useQuery(instrumentsQuery);

export const useInstrument = (id: string, { enabled = true } = {}) => useQuery({ queryKey: instrumentKeys.detail(id), queryFn: () => getInstrument(id), enabled });

/** Keeps showing the ones before while another instrument is added or left out. */
export const useComparison = (ids: readonly string[], { enabled = true } = {}) =>
  useQuery({ queryKey: instrumentKeys.comparison(ids), queryFn: () => compareInstruments(ids), enabled, placeholderData: keepPreviousData });

const PAGE_SIZE = 25;

export const useCatalog = (filters: CatalogFilters) =>
  useInfiniteQuery({
    queryKey: instrumentKeys.catalog(filters),
    queryFn: ({ pageParam }) => getInstrumentPage({ ...toQuery(filters), limit: PAGE_SIZE, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: ({ pageInfo }) => pageInfo.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });

/** The portfolio and the watchlist show names, asset classes, and prices from the catalog. */
function refreshCatalog(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: instrumentKeys.all });
  void queryClient.invalidateQueries({ queryKey: portfolioKeys.all });
  refreshAlerts(queryClient);
}

/** `change` is for an instrument that exists; `create` for a new one. */
export type InstrumentChange = { create: CreateInstrument } | { instrument: Instrument; change: UpdateInstrument };

export function useSaveInstrument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ idempotencyKey, ...input }: InstrumentChange & { idempotencyKey: string }) =>
      "create" in input ? createInstrument(input.create, idempotencyKey) : updateInstrument(input.instrument, input.change, idempotencyKey),
    // After a failure too: the version on screen may be outdated.
    onSettled: () => refreshCatalog(queryClient),
  });
}
