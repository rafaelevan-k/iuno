import type { Settings } from "@iuno/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getSettings, saveSettings } from "@/lib/api/settings";
import { aiKeys } from "./ai";

const queryKey = ["settings"] as const;

export const useSettings = () => useQuery({ queryKey, queryFn: getSettings });

export function useTurnOnAi() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ settings, idempotencyKey }: { settings: Settings; idempotencyKey: string }) => saveSettings({ ...settings, aiEnabled: true }, idempotencyKey),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKey, saved);
      return queryClient.invalidateQueries({ queryKey: aiKeys.usage });
    },
    // Changed from somewhere else: the next try starts from the newest ones.
    onError: () => queryClient.invalidateQueries({ queryKey }),
  });
}
