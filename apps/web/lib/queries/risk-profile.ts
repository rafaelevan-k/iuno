import type { CreateRiskAssessment } from "@iuno/contracts";
import { queryOptions, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { nextCursor } from "@/lib/api/client";
import { createRiskAssessment, getRiskAssessment, getRiskAssessments, getRiskQuestionnaire } from "@/lib/api/risk-profile";
import { onboardingKeys } from "./onboarding";
import { usePageQuery } from "./use-page-query";

export const riskProfileKeys = {
  questionnaire: ["risk-profile", "questionnaire"] as const,
  current: ["risk-profile", "current"] as const,
  history: ["risk-profile", "history"] as const,
};
const PAGE_SIZE = 20;

export const useRiskQuestionnaire = () => useQuery({ queryKey: riskProfileKeys.questionnaire, queryFn: getRiskQuestionnaire });
export const riskAssessmentQuery = queryOptions({ queryKey: riskProfileKeys.current, queryFn: getRiskAssessment });
export const useRiskAssessment = () => usePageQuery(riskAssessmentQuery);

/** Newest first. */
export const useRiskHistory = () => useInfiniteQuery({
  queryKey: riskProfileKeys.history,
  queryFn: ({ pageParam }) => getRiskAssessments({ limit: PAGE_SIZE, cursor: pageParam }),
  initialPageParam: undefined as string | undefined,
  getNextPageParam: nextCursor,
});

export function useSaveRiskAssessment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ input, version, idempotencyKey }: { input: CreateRiskAssessment; version: number; idempotencyKey: string }) =>
      createRiskAssessment(input, version, idempotencyKey),
    onSuccess: (saved) => {
      queryClient.setQueryData(riskProfileKeys.current, saved);
      void queryClient.invalidateQueries({ queryKey: riskProfileKeys.history });
      // The step that needs the risk profile is open now.
      void queryClient.invalidateQueries({ queryKey: onboardingKeys.progress });
    },
  });
}
