import type { CreateFinancialBaseline } from "@iuno/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFinancialBaseline, getFinancialBaseline } from "@/lib/api/financial-baseline";
import { onboardingKeys } from "./onboarding";

const currentBaselineKey = ["financial-baseline", "current"] as const;

export const useFinancialBaseline = () => useQuery({ queryKey: currentBaselineKey, queryFn: getFinancialBaseline });

export function useSaveFinancialBaseline() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ input, version, idempotencyKey }: { input: CreateFinancialBaseline; version: number; idempotencyKey: string }) =>
      createFinancialBaseline(input, version, idempotencyKey),
    onSuccess: (saved) => {
      queryClient.setQueryData(currentBaselineKey, saved);
      // The step that needs the baseline is open now.
      void queryClient.invalidateQueries({ queryKey: onboardingKeys.progress });
    },
  });
}
