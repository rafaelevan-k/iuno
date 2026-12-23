import type { RecordCorporateAction } from "@iuno/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { cancelCorporateAction, getCorporateActions, recordCorporateAction } from "@/lib/api/corporate-actions";
import { instrumentKeys } from "./instruments";
import { ledgerMayDiffer, refreshLedger } from "./portfolio";
import { priceKeys } from "./prices";
import { refreshAlerts } from "./watchlist";

export const corporateActionKeys = {
  all: ["corporate-actions"] as const,
  of: (instrumentId: string) => [...corporateActionKeys.all, instrumentId] as const,
};

export const useCorporateActions = (instrumentId: string) => useQuery({ queryKey: corporateActionKeys.of(instrumentId), queryFn: () => getCorporateActions(instrumentId) });

/** An action changes units, average costs, and which prices can be compared. */
function useRefreshAfterAction() {
  const queryClient = useQueryClient();
  return () => {
    for (const { all } of [corporateActionKeys, priceKeys, instrumentKeys]) void queryClient.invalidateQueries({ queryKey: all });
    refreshLedger(queryClient);
    refreshAlerts(queryClient);
  };
}

/** One key per intended change: keep it when sending the same change again. */
type Keyed = { instrumentId: string; idempotencyKey: string };

export function useRecordCorporateAction() {
  const refresh = useRefreshAfterAction();
  return useMutation({
    mutationFn: ({ instrumentId, input, idempotencyKey }: Keyed & { input: RecordCorporateAction }) => recordCorporateAction(instrumentId, input, idempotencyKey),
    onSuccess: refresh,
    onError: (error) => { if (ledgerMayDiffer(error)) refresh(); },
  });
}

export function useCancelCorporateAction() {
  const refresh = useRefreshAfterAction();
  return useMutation({
    mutationFn: ({ instrumentId, actionId, idempotencyKey }: Keyed & { actionId: string }) => cancelCorporateAction(instrumentId, actionId, idempotencyKey),
    onSuccess: refresh,
    onError: (error) => { if (ledgerMayDiffer(error)) refresh(); },
  });
}
