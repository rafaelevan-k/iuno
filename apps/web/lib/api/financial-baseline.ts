import { FinancialBaselineSchema, type CreateFinancialBaseline } from "@iuno/contracts";
import { apiRequest, mutationHeaders, nullWhenMissing } from "./client";

const BASELINES = "/v1/profile/financial-baselines";

/** `null` until the first one is recorded. */
export const getFinancialBaseline = () => nullWhenMissing(apiRequest(`${BASELINES}/current`, FinancialBaselineSchema));

/** Adds a version after `version`, which is 0 for the first one. */
export const createFinancialBaseline = (input: CreateFinancialBaseline, version: number, idempotencyKey: string) =>
  apiRequest(BASELINES, FinancialBaselineSchema, { method: "POST", headers: mutationHeaders(idempotencyKey, version), body: JSON.stringify(input) });
