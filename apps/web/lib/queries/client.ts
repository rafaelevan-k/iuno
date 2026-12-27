import { hashKey, MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { IunoApiError, isUnreachable } from "@/lib/api/client";
import { leaveFor } from "@/lib/auth/leave";
import { loginPath } from "@/lib/auth/redirect";
import { showAge, withSnapshot } from "@/lib/offline/snapshots";
import { forgetSnapshots } from "@/lib/offline/storage";
import { checkService, SERVICE_STATUS } from "./service";

const MAX_RETRIES = 2;

/** Only failures that can pass by themselves. A 4xx gets the same answer again, and so does a missing key of the journal. */
export function isTransient(error: unknown) {
  return error instanceof IunoApiError && error.code !== "JOURNAL_UNAVAILABLE" && error.code !== "ASSISTANT_UNAVAILABLE" && (error.code === "NETWORK" || error.code === "TIMEOUT" || error.status >= 500);
}

const pause = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });
const LONGEST_SAVE_MS = 2_000;

/**
 * A form that just kept its change on this device closes first. The user comes
 * back to this address, and an empty form would look as if nothing was saved.
 */
async function formsToClose(client: QueryClient) {
  for (const end = Date.now() + LONGEST_SAVE_MS; client.isMutating() > 0 && Date.now() < end;) await pause(20);
  await pause(0);
}

export function createQueryClient({ retryDelay }: { retryDelay?: number } = {}) {
  let leaving = false;
  /** Several requests can find out at the same time; only the first one leaves. */
  const onError = (error: unknown) => {
    if (leaving || !(error instanceof IunoApiError) || error.code !== "AUTHENTICATION_REQUIRED") return;
    leaving = true;
    // Another device can have ended this session, for example because this one is lost.
    void Promise.all([forgetSnapshots(), formsToClose(client)]).then(() => leaveFor(loginPath(window.location.pathname + window.location.search, { expired: true })));
  };

  const client = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        // The check itself is asked again after a while. Doing that here would never end.
        if (isUnreachable(error) && query.queryHash !== hashKey(SERVICE_STATUS)) checkService(client);
        onError(error);
      },
      onSuccess: (_data, query) => showAge(query),
    }),
    mutationCache: new MutationCache({
      onError: (error) => {
        if (isUnreachable(error)) checkService(client);
        onError(error);
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        // Try even when the browser reports no connection: a paused query would look like endless loading.
        networkMode: "always",
        persister: withSnapshot,
        retry: (failures, error) => failures < MAX_RETRIES && isTransient(error),
        ...(retryDelay === undefined ? {} : { retryDelay }),
      },
      // The user decides whether to send a change again; the page keeps its key.
      mutations: { networkMode: "always", retry: false },
    },
  });
  return client;
}
