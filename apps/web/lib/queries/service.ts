import { ReadinessResponseSchema } from "@iuno/contracts";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";

/** Whether the API and its database answer. Checked every minute while the page is visible. */
export const useServiceStatus = () => useQuery({
  queryKey: ["service-status"],
  queryFn: () => apiRequest("/v1/ready", ReadinessResponseSchema),
  refetchInterval: 60_000,
});
