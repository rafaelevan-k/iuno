import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { IunoApiError } from "@/lib/api/client";
import { leaveFor } from "@/lib/auth/leave";
import { loginPath } from "@/lib/auth/redirect";

const MAX_RETRIES = 2;

/** Only failures that can pass by themselves. A 4xx gets the same answer again, and so does a missing key of the journal. */
export function isTransient(error: unknown) {
  return error instanceof IunoApiError && error.code !== "JOURNAL_UNAVAILABLE" && error.code !== "ASSISTANT_UNAVAILABLE" && (error.code === "NETWORK" || error.code === "TIMEOUT" || error.status >= 500);
}

export function createQueryClient({ retryDelay }: { retryDelay?: number } = {}) {
  let leaving = false;
  /** Several requests can find out at the same time; only the first one leaves. */
  const onError = (error: unknown) => {
    if (leaving || !(error instanceof IunoApiError) || error.code !== "AUTHENTICATION_REQUIRED") return;
    leaving = true;
    leaveFor(loginPath(window.location.pathname + window.location.search, { expired: true }));
  };

  return new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        // Try even when the browser reports no connection: a paused query would look like endless loading.
        networkMode: "always",
        retry: (failures, error) => failures < MAX_RETRIES && isTransient(error),
        ...(retryDelay === undefined ? {} : { retryDelay }),
      },
      // The user decides whether to send a change again; the page keeps its key.
      mutations: { networkMode: "always", retry: false },
    },
  });
}
