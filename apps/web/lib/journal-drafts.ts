import { EmotionSchema } from "@iuno/contracts";
import { useSyncExternalStore } from "react";
import { z } from "zod";

/**
 * What was written and not saved yet, so that closing the tab does not lose it.
 * It stays readable on this device, unlike the journal itself, so signing out
 * removes it. FE31 moves it to the encrypted database on the device.
 */
const PREFIX = "iuno:journal-draft:";

const DraftSchema = z.object({
  savedAt: z.iso.datetime(),
  /** The version it changes; null for a new entry. */
  version: z.number().int().nullable(),
  values: z.object({
    thesis: z.string(),
    expectation: z.string(),
    emotion: EmotionSchema.nullable(),
    reviewOn: z.string(),
    instrumentId: z.string(),
    transactionId: z.string(),
    recommendationId: z.string(),
    aiAllowed: z.boolean(),
  }),
});
export type JournalDraft = z.infer<typeof DraftSchema>;
export type JournalValues = JournalDraft["values"];

/** Without an entry: the one draft of a new entry. */
type Place = { accountId: string; entryId: string | null };
const keyOf = ({ accountId, entryId }: Place) => `${PREFIX}${accountId}:${entryId ?? "new"}`;

const listeners = new Set<() => void>();
const tell = () => { for (const listener of listeners) listener(); };

/** The browser can refuse its storage, for example in a private window or when it is full. */
function attempt<Result>(work: (storage: Storage) => Result, otherwise: Result): Result {
  try {
    return work(window.localStorage);
  } catch {
    return otherwise;
  }
}

export function readDraft(place: Place): JournalDraft | null {
  const text = attempt((storage) => storage.getItem(keyOf(place)), null);
  if (text === null) return null;
  try {
    return DraftSchema.parse(JSON.parse(text));
  } catch {
    return null; // Written by another version of Iuno.
  }
}

/** False when this device does not keep it. */
export function writeDraft(place: Place, draft: Omit<JournalDraft, "savedAt">): boolean {
  const saved = attempt((storage) => { storage.setItem(keyOf(place), JSON.stringify({ ...draft, savedAt: new Date().toISOString() })); return true; }, false);
  tell();
  return saved;
}

export function removeDraft(place: Place) {
  attempt((storage) => storage.removeItem(keyOf(place)), undefined);
  tell();
}

/** Of every account that wrote on this device. */
export function removeAllDrafts() {
  attempt((storage) => { for (const key of Object.keys(storage)) if (key.startsWith(PREFIX)) storage.removeItem(key); }, undefined);
  tell();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Written or saved in another tab.
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Whether a new entry is waiting to be finished. */
export const useHasNewDraft = (accountId: string | undefined) =>
  useSyncExternalStore(subscribe, () => accountId !== undefined && readDraft({ accountId, entryId: null }) !== null, () => false);
