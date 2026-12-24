import { BehaviorSignalPageSchema, BehaviorSignalReceiptSchema, type BehaviorSignal, type BehaviorSignalQuery, type CorrectBehaviorSignal } from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

const SIGNALS = "/v1/behavior/signals";
type VersionedSignal = Pick<BehaviorSignal, "id" | "version">;

/** Newest first. */
export function getSignalPage({ status, limit, cursor }: Partial<BehaviorSignalQuery>) {
  const query = new URLSearchParams(Object.entries({ status, limit: limit?.toString(), cursor }).filter((entry): entry is [string, string] => entry[1] !== undefined));
  return apiRequest(`${SIGNALS}?${query}`, BehaviorSignalPageSchema);
}

export const answerSignal = ({ id, version }: VersionedSignal, answer: "confirm" | "dismiss", idempotencyKey: string) =>
  apiRequest(`${SIGNALS}/${id}/${answer}`, BehaviorSignalReceiptSchema, { method: "POST", headers: mutationHeaders(idempotencyKey, version) });

export const correctSignal = ({ id, version }: VersionedSignal, input: CorrectBehaviorSignal, idempotencyKey: string) =>
  apiRequest(`${SIGNALS}/${id}/correction`, BehaviorSignalReceiptSchema, { method: "PUT", headers: mutationHeaders(idempotencyKey, version), body: JSON.stringify(input) });

export const removeSignal = ({ id, version }: VersionedSignal, idempotencyKey: string) =>
  apiRequest<void>(`${SIGNALS}/${id}`, null, { method: "DELETE", headers: mutationHeaders(idempotencyKey, version) });
