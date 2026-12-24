import type { JournalQuery, OutcomeReviewStatus } from "@iuno/contracts";
import type { QueryClient } from "@tanstack/react-query";

export type JournalFilter = Pick<JournalQuery, "search" | "emotion" | "instrumentId">;

export const journalKeys = {
  all: ["journal"] as const,
  list: (filters: JournalFilter) => ["journal", "list", filters] as const,
  one: (id: string) => ["journal", "one", id] as const,
};

export const reviewKeys = {
  all: ["reviews"] as const,
  list: (status: OutcomeReviewStatus) => ["reviews", "list", status] as const,
  one: (id: string) => ["reviews", "one", id] as const,
  quality: ["reviews", "quality"] as const,
};

/** The review of an entry follows its date, and the other way around. */
export const refreshJournal = (queryClient: QueryClient) =>
  Promise.all([journalKeys.all, reviewKeys.all].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
