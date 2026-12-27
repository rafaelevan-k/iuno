import type { Onboarding, RecordConsent } from "@iuno/contracts";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsents, getOnboarding, recordConsent, updateOnboarding, type OnboardingStep } from "@/lib/api/onboarding";
import { usePageQuery } from "./use-page-query";

export const onboardingKeys = {
  progress: ["onboarding", "progress"] as const,
  consents: ["onboarding", "consents"] as const,
};

export const onboardingQuery = queryOptions({ queryKey: onboardingKeys.progress, queryFn: getOnboarding });
export const useOnboarding = () => usePageQuery(onboardingQuery);
export const useConsents = () => useQuery({ queryKey: onboardingKeys.consents, queryFn: getConsents });

/** Never started. Someone who did start may leave and continue later. */
export const isNewUser = (onboarding: Onboarding) => onboarding.status === "in_progress" && onboarding.version === 0;

/** False again when something required is missing, such as consent to a changed text. */
export const isOnboardingFinished = (onboarding: Onboarding) => onboarding.status === "completed" && onboarding.missing.length === 0;

/** Saves where the user is, so that is where a reload or another device continues. */
export function useGoToStep() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (step: OnboardingStep) => updateOnboarding({ currentStep: step }),
    onSuccess: (saved) => queryClient.setQueryData(onboardingKeys.progress, saved),
    // The step may have been locked in the meantime.
    onError: () => void queryClient.invalidateQueries({ queryKey: onboardingKeys.progress }),
  });
}

/** Confirms the answers. The API refuses while something required is missing. */
export function useCompleteOnboarding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => updateOnboarding({ completed: true }),
    onSuccess: (saved) => queryClient.setQueryData(onboardingKeys.progress, saved),
    // Shows the step that has to be done first.
    onError: () => void queryClient.invalidateQueries({ queryKey: onboardingKeys.progress }),
  });
}

/** Records the consents one by one, then returns where the user continues. */
export function useSaveConsents() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (consents: RecordConsent[]) => {
      for (const consent of consents) await recordConsent(consent);
      const onboarding = await getOnboarding();
      // Someone who only had to agree again returns to the step they were on.
      return onboarding.currentStep === "consent" ? updateOnboarding({ currentStep: "baseline" }) : onboarding;
    },
    onSuccess: (saved) => queryClient.setQueryData(onboardingKeys.progress, saved),
    // Also after a failure: some of them may have been recorded.
    onSettled: () => queryClient.invalidateQueries({ queryKey: onboardingKeys.consents }),
  });
}
