import type { CreateFinancialBaseline } from "@iuno/contracts";
import { queryOptions, useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { nextCursor } from "@/lib/api/client";
import { createFinancialBaseline, getFinancialBaseline, getFinancialBaselines } from "@/lib/api/financial-baseline";
import { onboardingKeys } from "./onboarding";
import { riskProfileKeys } from "./risk-profile";
import { usePageQuery } from "./use-page-query";

const currentBaselineKey = ["financial-baseline", "current"] as const;
const historyKey = ["financial-baseline", "history"] as const;
const PAGE_SIZE = 20;

export const baselineQuery = queryOptions({ queryKey: currentBaselineKey, queryFn: getFinancialBaseline });
export const useFinancialBaseline = () => usePageQuery(baselineQuery);

/** Newest first. */
export const useBaselineHistory = () => useInfiniteQuery({
  queryKey: historyKey,
  queryFn: ({ pageParam }) => getFinancialBaselines({ limit: PAGE_SIZE, cursor: pageParam }),
  initialPageParam: undefined as string | undefined,
  getNextPageParam: nextCursor,
});

export function useSaveFinancialBaseline() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ input, version, idempotencyKey }: { input: CreateFinancialBaseline; version: number; idempotencyKey: string }) =>
      createFinancialBaseline(input, version, idempotencyKey),
    onSuccess: (saved) => {
      queryClient.setQueryData(currentBaselineKey, saved);
      void queryClient.invalidateQueries({ queryKey: historyKey });
      // The step that needs the baseline is open now.
      void queryClient.invalidateQueries({ queryKey: onboardingKeys.progress });
      // A big change in the baseline asks for a new risk assessment.
      void queryClient.invalidateQueries({ queryKey: riskProfileKeys.current });
    },
  });
}
