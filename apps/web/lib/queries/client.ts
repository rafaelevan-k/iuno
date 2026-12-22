import { QueryClient } from "@tanstack/react-query";
import { IunoApiError } from "@/lib/api/client";

const MAX_RETRIES = 2;

/** Only failures that can pass by themselves. A 4xx gets the same answer again. */
export function isTransient(error: unknown) {
  return error instanceof IunoApiError && (error.code === "NETWORK" || error.code === "TIMEOUT" || error.status >= 500);
}

export function createQueryClient({ retryDelay }: { retryDelay?: number } = {}) {
  return new QueryClient({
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
