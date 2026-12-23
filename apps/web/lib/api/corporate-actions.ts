import { CorporateActionListSchema, CorporateActionSchema, type RecordCorporateAction } from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

const pathOf = (instrumentId: string) => `/v1/instruments/${instrumentId}/corporate-actions`;

export const getCorporateActions = async (instrumentId: string) => (await apiRequest(pathOf(instrumentId), CorporateActionListSchema)).items;

export const recordCorporateAction = (instrumentId: string, input: RecordCorporateAction, idempotencyKey: string) =>
  apiRequest(pathOf(instrumentId), CorporateActionSchema, { method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(input) });

export const cancelCorporateAction = (instrumentId: string, actionId: string, idempotencyKey: string) =>
  apiRequest<void>(`${pathOf(instrumentId)}/${actionId}`, null, { method: "DELETE", headers: mutationHeaders(idempotencyKey) });
