import type { CreateRiskAssessment } from "@iuno/contracts";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createRiskAssessment, getRiskAssessment, getRiskQuestionnaire } from "@/lib/api/risk-profile";
import { onboardingKeys } from "./onboarding";

export const riskProfileKeys = {
  questionnaire: ["risk-profile", "questionnaire"] as const,
  current: ["risk-profile", "current"] as const,
};

export const useRiskQuestionnaire = () => useQuery({ queryKey: riskProfileKeys.questionnaire, queryFn: getRiskQuestionnaire });
export const riskAssessmentQuery = queryOptions({ queryKey: riskProfileKeys.current, queryFn: getRiskAssessment });
export const useRiskAssessment = () => useQuery(riskAssessmentQuery);

export function useSaveRiskAssessment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ input, version, idempotencyKey }: { input: CreateRiskAssessment; version: number; idempotencyKey: string }) =>
      createRiskAssessment(input, version, idempotencyKey),
    onSuccess: (saved) => {
      queryClient.setQueryData(riskProfileKeys.current, saved);
      // The step that needs the risk profile is open now.
      void queryClient.invalidateQueries({ queryKey: onboardingKeys.progress });
    },
  });
}
