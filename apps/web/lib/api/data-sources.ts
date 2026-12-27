import { DataSourceOverviewSchema, IndicatorOverviewSchema, IndicatorValueSchema, type RecordIndicator } from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

export const getDataSources = () => apiRequest("/v1/data-sources", DataSourceOverviewSchema);

export const getIndicators = () => apiRequest("/v1/indicators", IndicatorOverviewSchema);

/** The same day again is a correction. */
export const recordIndicator = (input: RecordIndicator, idempotencyKey: string) =>
  apiRequest("/v1/indicators", IndicatorValueSchema, { method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(input) });
