import type { DataHealth, SystemHealth } from "@iuno/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { askForPrices, getDataHealth, getSystemHealth, retryJob } from "@/lib/api/health";
import { useIsConnected } from "@/lib/offline/connection";
import { refreshPriceData } from "./prices";

const keys = { all: ["health"] as const, data: ["health", "data"] as const, system: ["health", "system"] as const };
const EVERY_MS = 60_000;
/** While the user waits for how something ends. */
const EVERY_MS_WHILE_BUSY = 3_000;

/** Something runs, or is about to. What waits for its next attempt, or for a clock that stopped, can take hours. */
export const isWorking = ({ jobs: { waiting, retrying, overdue, running } }: SystemHealth) => running + waiting - retrying - overdue > 0;

export function useDataHealth() {
  const client = useQueryClient();
  return useQuery({
    queryKey: keys.data,
    queryFn: async () => {
      const before = client.getQueryData<DataHealth>(keys.data);
      const now = await getDataHealth();
      if (before !== undefined && before.refresh.lastFinishedAt !== now.refresh.lastFinishedAt) refreshPriceData(client);
      return now;
    },
    enabled: useIsConnected(),
    staleTime: 0,
    refetchInterval: ({ state }) => state.data?.refresh.status === "running" ? EVERY_MS_WHILE_BUSY : EVERY_MS,
  });
}

export const useSystemHealth = () => useQuery({
  queryKey: keys.system,
  queryFn: getSystemHealth,
  enabled: useIsConnected(),
  staleTime: 0,
  refetchInterval: ({ state }) => state.data !== undefined && isWorking(state.data) ? EVERY_MS_WHILE_BUSY : EVERY_MS,
});

export function useAskForPrices() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => askForPrices(crypto.randomUUID()),
    onSuccess: (refresh) => client.setQueryData<DataHealth>(keys.data, (health) => health && { ...health, refresh }),
    // It can have been asked for elsewhere, or the source can be down by now.
    onError: () => client.invalidateQueries({ queryKey: keys.data }),
  });
}

export function useRetryJob() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => retryJob(id, crypto.randomUUID()),
    // Waits, so that the list no longer shows it as failed by the time this is done.
    onSettled: () => client.invalidateQueries({ queryKey: keys.all }),
  });
}
