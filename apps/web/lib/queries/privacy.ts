import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { cancelAccountDeletion, deleteAccount, getAccountDeletion, getDataExport, requestDataExport } from "@/lib/api/privacy";
import { forgetDevice } from "@/lib/auth/forget-device";
import { leaveFor } from "@/lib/auth/leave";
import { DELETION_PLANNED_PAGE, rememberDeletion } from "@/lib/planned-deletion";
import { usePageQuery } from "./use-page-query";

const EXPORT = ["privacy", "export"] as const;
const DELETION = ["privacy", "deletion"] as const;
const ASK_AGAIN_MS = 2_000;

/** Asks again until the file is there. */
export const useDataExport = () => useQuery({ queryKey: EXPORT, queryFn: getDataExport, staleTime: 0, refetchInterval: ({ state }) => state.data?.status === "queued" ? ASK_AGAIN_MS : false });

export function useRequestDataExport() {
  const queryClient = useQueryClient();
  return useMutation({
    // As long as one is being made, asking again gives the same one.
    mutationFn: () => requestDataExport(crypto.randomUUID()),
    onSuccess: (requested) => queryClient.setQueryData(EXPORT, requested),
  });
}

export const useAccountDeletion = () => usePageQuery({ queryKey: DELETION, queryFn: getAccountDeletion });

/** The user is signed out everywhere after this, so it also clears this device and leaves. */
export function useDeleteAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (idempotencyKey: string) => {
      rememberDeletion(await deleteAccount(idempotencyKey));
      await forgetDevice();
      leaveFor(DELETION_PLANNED_PAGE);
    },
    // The sign-in can have become too old while the page was open.
    onError: () => queryClient.invalidateQueries({ queryKey: DELETION }),
  });
}

export function useCancelAccountDeletion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => cancelAccountDeletion(crypto.randomUUID()),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: DELETION }),
  });
}
