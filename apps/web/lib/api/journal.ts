import { JournalEntrySchema, JournalPageSchema, JournalReceiptSchema, type JournalEntry, type JournalQuery, type WriteJournalEntry } from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

const JOURNAL = "/v1/journal";
type VersionedEntry = Pick<JournalEntry, "id" | "version">;

/** Newest first. */
export function getJournalPage(filters: Partial<JournalQuery>) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) if (value !== undefined) query.set(name, String(value));
  return apiRequest(`${JOURNAL}?${query}`, JournalPageSchema);
}
export const getJournalEntry = (id: string) => apiRequest(`${JOURNAL}/${id}`, JournalEntrySchema);

// Changes answer with the version only: the API keeps its answers for a day, and must not keep the text readable.
export const createJournalEntry = (input: WriteJournalEntry, idempotencyKey: string) =>
  apiRequest(JOURNAL, JournalReceiptSchema, { method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(input) });

export const replaceJournalEntry = ({ id, version }: VersionedEntry, input: WriteJournalEntry, idempotencyKey: string) =>
  apiRequest(`${JOURNAL}/${id}`, JournalReceiptSchema, { method: "PUT", headers: mutationHeaders(idempotencyKey, version), body: JSON.stringify(input) });

export const removeJournalEntry = ({ id, version }: VersionedEntry, idempotencyKey: string) =>
  apiRequest<void>(`${JOURNAL}/${id}`, null, { method: "DELETE", headers: mutationHeaders(idempotencyKey, version) });

export const restoreJournalEntry = (id: string, idempotencyKey: string) =>
  apiRequest(`${JOURNAL}/${id}/restore`, JournalReceiptSchema, { method: "POST", headers: mutationHeaders(idempotencyKey) });
