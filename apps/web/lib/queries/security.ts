import { useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { addPasskey, changePassword, createBackupCodes, endOtherSessions, endSession, getPasskeys, getSessions, getSignInMethods, prepareTwoFactor, removePasskey, renamePasskey, turnOffTwoFactor, turnOnTwoFactor } from "@/lib/auth/client";
import { toApiError } from "@/lib/auth/errors";
import { sessionKeys } from "./session";

const keys = { sessions: ["security", "sessions"] as const, passkeys: ["security", "passkeys"] as const, methods: ["security", "methods"] as const };

/** An ended session is noticed by the query client, which only knows the errors of the API. */
const ask = <Input, Data>(request: (input: Input) => Promise<Data>) => (input: Input) => request(input).catch((error: unknown) => { throw toApiError(error); });

export const useSessions = () => useQuery({ queryKey: keys.sessions, queryFn: ask(() => getSessions()) });
export const usePasskeys = () => useQuery({ queryKey: keys.passkeys, queryFn: ask(() => getPasskeys()) });
export const useSignInMethods = () => useQuery({ queryKey: keys.methods, queryFn: ask(() => getSignInMethods()) });

/** Waits for what changed, so the page shows it once the work is done. */
function useChange<Input, Data>(request: (input: Input) => Promise<Data>, ...affected: QueryKey[]) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ask(request),
    // Also after a failure: it may have been changed from somewhere else.
    onSettled: () => Promise.all(affected.map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  });
}

export const useEndSession = () => useChange(endSession, keys.sessions);
export const useEndOtherSessions = () => useChange<void, unknown>(endOtherSessions, keys.sessions);
export const useChangePassword = () => useChange(changePassword, keys.sessions);
export const usePrepareTwoFactor = () => useChange(prepareTwoFactor);
/** The session gets a new token when this changes. */
export const useTurnOnTwoFactor = () => useChange(turnOnTwoFactor, sessionKeys.account, keys.sessions);
export const useTurnOffTwoFactor = () => useChange(turnOffTwoFactor, sessionKeys.account, keys.sessions);
export const useCreateBackupCodes = () => useChange(createBackupCodes);
export const useAddPasskey = () => useChange(addPasskey, keys.passkeys);
export const useRenamePasskey = () => useChange(renamePasskey, keys.passkeys);
export const useRemovePasskey = () => useChange(removePasskey, keys.passkeys);
