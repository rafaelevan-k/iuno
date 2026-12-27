import type { RecordIndicator } from "@iuno/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getDataSources, getIndicators, recordIndicator } from "@/lib/api/data-sources";

const keys = { sources: ["data-sources"] as const, indicators: ["indicators"] as const };

export const useDataSources = () => useQuery({ queryKey: keys.sources, queryFn: getDataSources });
export const useIndicators = () => useQuery({ queryKey: keys.indicators, queryFn: getIndicators });

export function useRecordIndicator() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: RecordIndicator; idempotencyKey: string }) => recordIndicator(input, idempotencyKey),
    // Waits, so the dialog closes on the new value.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.indicators }),
  });
}
