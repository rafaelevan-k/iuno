import type { RecordConsent } from "@iuno/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getAiUsage } from "@/lib/api/ai";
import { recordConsent } from "@/lib/api/onboarding";
import { onboardingKeys } from "./onboarding";

export const aiKeys = {
  usage: ["ai", "usage"] as const,
  /** What can go along with a question, which depends on the consents too. */
  assistantOptions: ["ai", "assistant-options"] as const,
};

/** Every question changes it, also those that were asked elsewhere. */
export const useAiUsage = () => useQuery({ queryKey: aiKeys.usage, queryFn: getAiUsage, staleTime: 0 });

/** For a rejected `mutateAsync` whose error the component shows. Its `mutate` would not say that it worked once the component is gone. */
export const showsItself = () => undefined;

/** Records one consent, for where it is needed instead of in the onboarding. */
export function useRecordConsent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (consent: RecordConsent) => recordConsent(consent),
    onSuccess: async (consents) => {
      queryClient.setQueryData(onboardingKeys.consents, consents);
      await Promise.all([aiKeys.usage, aiKeys.assistantOptions].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    },
    // The text may have changed, or the one that it builds on.
    onError: () => queryClient.invalidateQueries({ queryKey: onboardingKeys.consents }),
  });
}
