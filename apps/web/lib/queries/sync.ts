import type { ResolveSyncConflict, SyncConflict, SyncConflictList } from "@iuno/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConflicts, previewConflict, resolveConflict } from "@/lib/api/sync";
import { useIsConnected } from "@/lib/offline/connection";
import { refreshAfter, synchronize } from "./changes";
import { portfolioKeys } from "./portfolio";
import { conflictKeys } from "./sync-keys";

/**
 * What the user has to choose about, from every device. Only the server knows
 * both versions, so nothing of it is kept on this device.
 */
export const useConflicts = () => useQuery({ queryKey: conflictKeys.list, queryFn: getConflicts, enabled: useIsConnected(), staleTime: 0 });

/**
 * Follows the portfolio, because every other transaction changes the answer too.
 * Turn it off while the conflict is being settled: afterwards there is no answer any more.
 */
export const useConflictPreview = (id: string, choice: ResolveSyncConflict, enabled: boolean) =>
  useQuery({ queryKey: [...portfolioKeys.all, "conflict-preview", id, choice], queryFn: () => previewConflict(id, choice), enabled, staleTime: 0 });

type Choice = { conflict: SyncConflict; choice: ResolveSyncConflict; idempotencyKey: string };

/** The conflict stays in the list until `forgetConflict`, so that a page can show it until it has moved on. */
export function useResolveConflict() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ conflict, choice, idempotencyKey }: Choice) => resolveConflict(conflict.id, choice, idempotencyKey),
    onSuccess: async (_result, { conflict: { entity, device }, choice }) => {
      // This device may still have the change in its queue, and others that wait for it.
      await synchronize(client, { everything: true });
      if (choice.choice !== "server") await refreshAfter(client, [{ entity, data: device }]);
    },
    // Somebody else may have chosen, or changed the version on the server once more.
    onError: () => client.invalidateQueries({ queryKey: conflictKeys.all }),
  });
}

export function useForgetConflict() {
  const client = useQueryClient();
  return (id: string) => {
    client.setQueryData<SyncConflictList>(conflictKeys.list, (list) => list && { items: list.items.filter((item) => item.id !== id), total: Math.max(0, list.total - 1) });
    void client.invalidateQueries({ queryKey: conflictKeys.all });
  };
}
