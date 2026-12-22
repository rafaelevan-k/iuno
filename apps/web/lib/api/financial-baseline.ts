import { FinancialBaselineSchema, type CreateFinancialBaseline, type FinancialBaseline } from "@iuno/contracts";
import { apiRequest, IunoApiError, mutationHeaders } from "./client";

const BASELINES = "/v1/profile/financial-baselines";

/** `null` until the first one is recorded. */
export async function getFinancialBaseline(): Promise<FinancialBaseline | null> {
  try {
    return await apiRequest(`${BASELINES}/current`, FinancialBaselineSchema);
  } catch (error) {
    if (error instanceof IunoApiError && error.code === "RESOURCE_NOT_FOUND") return null;
    throw error;
  }
}

/** Adds a version after `version`, which is 0 for the first one. */
export const createFinancialBaseline = (input: CreateFinancialBaseline, version: number, idempotencyKey: string) =>
  apiRequest(BASELINES, FinancialBaselineSchema, { method: "POST", headers: mutationHeaders(idempotencyKey, version), body: JSON.stringify(input) });
