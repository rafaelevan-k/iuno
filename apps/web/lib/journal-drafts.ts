import { EmotionSchema } from "@iuno/contracts";
import { useEffect, useState } from "react";
import { z } from "zod";
import { keepDraftOf, readDraftOf, removeDraftOf, watchDraft } from "./offline/storage";

/**
 * What was written and not saved yet, so that closing the tab does not lose it.
 * It stays encrypted on this device until it is saved, discarded, or the user
 * signs out.
 */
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
export type DraftPlace = { accountId: string; entryId: string | null };
const NEW = "new";

/** Null when there is none, or when another version of Iuno wrote it. */
export const readDraft = async ({ accountId, entryId }: DraftPlace): Promise<JournalDraft | null> =>
  DraftSchema.safeParse(await readDraftOf(accountId, entryId ?? NEW)).data ?? null;

/** False when this device does not keep it. */
export const writeDraft = ({ accountId, entryId }: DraftPlace, draft: Omit<JournalDraft, "savedAt">): Promise<boolean> =>
  keepDraftOf(accountId, entryId ?? NEW, { ...draft, savedAt: new Date().toISOString() });

export const removeDraft = ({ entryId }: DraftPlace) => removeDraftOf(entryId ?? NEW);

/** Whether a new entry is waiting to be finished. */
export function useHasNewDraft(accountId: string | undefined) {
  const [exists, setExists] = useState(false);
  useEffect(() => accountId === undefined ? undefined : watchDraft(accountId, NEW, setExists), [accountId]);
  return exists;
}
