import type { JournalEntry, WriteJournalEntry } from "@iuno/contracts";
import { z } from "zod";
import { todayInJakarta } from "@/lib/format";
import type { JournalDraft, JournalValues } from "@/lib/journal-drafts";

export const EMPTY: JournalValues = { thesis: "", expectation: "", emotion: null, reviewOn: "", instrumentId: "", transactionId: "", recommendationId: "", aiAllowed: false };

export const valuesOf = ({ thesis, expectation, emotion, reviewOn, instrument, transaction, recommendation, aiAllowed }: JournalEntry): JournalValues => ({
  thesis,
  expectation: expectation ?? "",
  emotion,
  reviewOn: reviewOn ?? "",
  instrumentId: instrument?.id ?? "",
  transactionId: transaction?.id ?? "",
  recommendationId: recommendation?.id ?? "",
  aiAllowed,
});

const names = Object.keys(EMPTY) as (keyof JournalValues)[];
export const isSame = (values: JournalValues, other: JournalValues) => names.every((name) => values[name] === other[name]);

/** A review date that has passed may stay as it is. */
export const createSchema = (savedReview: string) => z.object({
  thesis: z.string().trim().min(3, "Tulis tesismu, minimal 3 huruf.").max(5_000, "Paling panjang 5.000 karakter."),
  expectation: z.string().trim().max(2_000, "Paling panjang 2.000 karakter."),
  emotion: z.custom<JournalValues["emotion"]>(),
  reviewOn: z.string().refine((date) => date === "" || date === savedReview || date >= todayInJakarta(), "Pilih hari ini atau sesudahnya."),
  instrumentId: z.string(),
  transactionId: z.string(),
  recommendationId: z.string(),
  aiAllowed: z.boolean(),
});

export const toRequest = ({ thesis, expectation, emotion, reviewOn, instrumentId, transactionId, recommendationId, aiAllowed }: JournalValues): WriteJournalEntry => ({
  thesis: thesis.trim(),
  expectation: expectation.trim() || null,
  emotion,
  reviewOn: reviewOn || null,
  instrumentId: instrumentId || null,
  transactionId: transactionId || null,
  recommendationId: recommendationId || null,
  aiAllowed,
});

/** A draft brings back the text, never a permission that the saved entry does not have. */
export const fromDraft = ({ values }: JournalDraft, entry: JournalEntry | null): JournalValues => ({ ...values, aiAllowed: values.aiAllowed && entry !== null && entry.aiAllowed });

/**
 * What the user wrote, on top of a newer version. The permission stays on only
 * if the newer version has it too, or the user has just given it here.
 */
export const onTopOf = (latest: JournalEntry, written: JournalValues, before: JournalEntry): JournalValues =>
  ({ ...written, aiAllowed: written.aiAllowed && (latest.aiAllowed || !before.aiAllowed) });
