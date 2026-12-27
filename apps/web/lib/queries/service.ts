import { ReadinessResponseSchema } from "@iuno/contracts";
import type { QueryClient } from "@tanstack/react-query";
import { apiRequest, isUnreachable } from "@/lib/api/client";
import { reportNoAnswer, useIsConnected } from "@/lib/offline/connection";
import { usePageQuery } from "./use-page-query";

export const SERVICE_STATUS = ["service-status"] as const;
const EVERY_MS = 60_000;
/** While there is no answer, so that the page notices soon when it is back. */
const EVERY_MS_WITHOUT_ANSWER = 5_000;

/** Whether the API and its database answer. Checked again and again while the page is visible. */
export const useServiceStatus = () => usePageQuery({
  queryKey: SERVICE_STATUS,
  queryFn: () => apiRequest("/v1/ready", ReadinessResponseSchema).catch((error: unknown) => {
    if (isUnreachable(error)) reportNoAnswer();
    throw error;
  }),
  // It is asked again soon anyway.
  retry: false,
  refetchInterval: useIsConnected() ? EVERY_MS : EVERY_MS_WITHOUT_ANSWER,
});

/** After a request that got no answer: was it only this one, or everything? */
export const checkService = (client: QueryClient) => void client.refetchQueries({ queryKey: SERVICE_STATUS }, { cancelRefetch: false });
