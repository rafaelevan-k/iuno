import type { CreateRecommendationRequest } from "@iuno/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { IunoApiError } from "@/lib/api/client";
import { getRecommendationJob, requestRecommendation } from "@/lib/api/recommendations";
import { onboardingKeys } from "./onboarding";
import { riskProfileKeys } from "./risk-profile";

const POLL_MS = 1_500;

export const recommendationKeys = {
  job: (id: string) => ["recommendations", "job", id] as const,
};

/** Asks again until the job is over. */
export const useRecommendationJob = (id: string) =>
  useQuery({ queryKey: recommendationKeys.job(id), queryFn: () => getRecommendationJob(id), refetchInterval: ({ state: { data } }) => data?.completedAt === null ? POLL_MS : false });

export function useRequestRecommendation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: CreateRecommendationRequest; idempotencyKey: string }) => requestRecommendation(input, idempotencyKey),
    onSuccess: (job) => queryClient.setQueryData(recommendationKeys.job(job.id), job),
    onError: (error) => {
      if (!(error instanceof IunoApiError) || error.code !== "PROFILE_INCOMPLETE") return;
      // Something was changed elsewhere. Waits, so the message comes together with what is missing.
      return Promise.all([onboardingKeys.progress, riskProfileKeys.current].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    },
  });
}
