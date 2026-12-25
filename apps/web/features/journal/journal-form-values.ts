import type { JournalEntry, WriteJournalEntry } from "@iuno/contracts";
import { z } from "zod";
import { todayInJakarta } from "@/lib/format";
import type { JournalDraft, JournalValues } from "@/lib/journal-drafts";
import { fieldsOfEntry } from "@/lib/offline/fields";

export const EMPTY: JournalValues = { thesis: "", expectation: "", emotion: null, reviewOn: "", instrumentId: "", transactionId: "", recommendationId: "", aiAllowed: false };

/** What was going to be sent. */
export const valuesOfRequest = ({ thesis, expectation, emotion, reviewOn, instrumentId, transactionId, recommendationId, aiAllowed }: WriteJournalEntry): JournalValues => ({
  thesis,
  expectation: expectation ?? "",
  emotion,
  reviewOn: reviewOn ?? "",
  instrumentId: instrumentId ?? "",
  transactionId: transactionId ?? "",
  recommendationId: recommendationId ?? "",
  aiAllowed,
});
export const valuesOf = (entry: JournalEntry) => valuesOfRequest(fieldsOfEntry(entry));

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

/** A draft brings back the text, never a permission that is not saved. */
export const fromDraft = ({ values }: JournalDraft, saved: JournalValues): JournalValues => ({ ...values, aiAllowed: values.aiAllowed && saved.aiAllowed });
