import type { CreateFinancialBaseline } from "@iuno/contracts";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFinancialBaseline, getFinancialBaseline } from "@/lib/api/financial-baseline";
import { onboardingKeys } from "./onboarding";
import { riskProfileKeys } from "./risk-profile";

const currentBaselineKey = ["financial-baseline", "current"] as const;

export const baselineQuery = queryOptions({ queryKey: currentBaselineKey, queryFn: getFinancialBaseline });
export const useFinancialBaseline = () => useQuery(baselineQuery);

export function useSaveFinancialBaseline() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ input, version, idempotencyKey }: { input: CreateFinancialBaseline; version: number; idempotencyKey: string }) =>
      createFinancialBaseline(input, version, idempotencyKey),
    onSuccess: (saved) => {
      queryClient.setQueryData(currentBaselineKey, saved);
      // The step that needs the baseline is open now.
      void queryClient.invalidateQueries({ queryKey: onboardingKeys.progress });
      // A big change in the baseline asks for a new risk assessment.
      void queryClient.invalidateQueries({ queryKey: riskProfileKeys.current });
    },
  });
}
