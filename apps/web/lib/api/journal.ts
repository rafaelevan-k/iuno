import { JournalEntrySchema, JournalPageSchema, JournalReceiptSchema, type JournalQuery } from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

const JOURNAL = "/v1/journal";

/** Newest first. */
export function getJournalPage(filters: Partial<JournalQuery>) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) if (value !== undefined) query.set(name, String(value));
  return apiRequest(`${JOURNAL}?${query}`, JournalPageSchema);
}
export const getJournalEntry = (id: string) => apiRequest(`${JOURNAL}/${id}`, JournalEntrySchema);

/** The other changes go through the queue, see `lib/queries/changes.ts`. */
export const restoreJournalEntry = (id: string, idempotencyKey: string) =>
  apiRequest(`${JOURNAL}/${id}/restore`, JournalReceiptSchema, { method: "POST", headers: mutationHeaders(idempotencyKey) });
