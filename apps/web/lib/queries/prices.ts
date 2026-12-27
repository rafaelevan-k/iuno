import type { CommitPriceImport, RecordPrice } from "@iuno/contracts";
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { commitPriceImport, getPriceHistory, previewPriceImport, recordPrice } from "@/lib/api/prices";
import { instrumentKeys } from "./instruments";
import { portfolioKeys } from "./portfolio";
import { refreshAlerts } from "./watchlist";

export const priceKeys = {
  all: ["prices"] as const,
  history: (instrumentId: string, from: string | undefined) => [...priceKeys.all, instrumentId, from] as const,
};

export const usePriceHistory = (instrumentId: string, from: string | undefined) =>
  useQuery({ queryKey: priceKeys.history(instrumentId, from), queryFn: () => getPriceHistory(instrumentId, from), placeholderData: keepPreviousData });

/** A new price changes the catalog and what the portfolio is worth. */
export function refreshPriceData(client: QueryClient) {
  for (const { all } of [priceKeys, instrumentKeys, portfolioKeys]) void client.invalidateQueries({ queryKey: all });
  refreshAlerts(client);
}
function useRefreshPrices() {
  const queryClient = useQueryClient();
  return () => refreshPriceData(queryClient);
}

/** One key per intended change: keep it when sending the same change again. */
type Keyed<Input> = { input: Input; idempotencyKey: string };

export function useRecordPrice() {
  const refresh = useRefreshPrices();
  return useMutation({ mutationFn: ({ input, idempotencyKey }: Keyed<RecordPrice>) => recordPrice(input, idempotencyKey), onSuccess: refresh });
}

export const usePreviewPriceImport = () => useMutation({ mutationFn: previewPriceImport });

export function useCommitPriceImport() {
  const refresh = useRefreshPrices();
  return useMutation({ mutationFn: ({ input, idempotencyKey }: Keyed<CommitPriceImport>) => commitPriceImport(input, idempotencyKey), onSettled: refresh });
}
