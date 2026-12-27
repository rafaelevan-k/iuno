import { DataHealthSchema, PriceRefreshSchema, RetriedJobSchema, SystemHealthSchema } from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

export const getDataHealth = () => apiRequest("/v1/data-health", DataHealthSchema);
export const getSystemHealth = () => apiRequest("/v1/system-health", SystemHealthSchema);

/** Asks every source for what is missing. Only starts it. */
export const askForPrices = (idempotencyKey: string) => apiRequest("/v1/data-health/refresh", PriceRefreshSchema, { method: "POST", headers: mutationHeaders(idempotencyKey) });
/** Gives a job that was given up one more attempt. Only starts it. */
export const retryJob = (id: string, idempotencyKey: string) => apiRequest(`/v1/system-health/jobs/${id}/retry`, RetriedJobSchema, { method: "POST", headers: mutationHeaders(idempotencyKey) });
