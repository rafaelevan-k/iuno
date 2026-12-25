import { keepPreviousData, skipToken, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getJournalEntry, getJournalPage, restoreJournalEntry } from "@/lib/api/journal";
import { journalKeys, refreshJournal, type JournalFilter } from "./journal-keys";

const PAGE_SIZE = 20;

/** Newest first. */
export const useJournal = (filters: JournalFilter) =>
  useInfiniteQuery({
    queryKey: journalKeys.list(filters),
    queryFn: ({ pageParam }) => getJournalPage({ ...filters, limit: PAGE_SIZE, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: ({ pageInfo }) => pageInfo.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });

/** One entry that the address names. */
export const useJournalEntry = (id: string | null) => useQuery({ queryKey: journalKeys.one(id ?? ""), queryFn: id === null ? skipToken : () => getJournalEntry(id) });

/** One key per intended change: keep it when sending the same change again. */
export function useRestoreEntry() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: ({ id, idempotencyKey }: { id: string; idempotencyKey: string }) => restoreJournalEntry(id, idempotencyKey), onSettled: () => refreshJournal(queryClient) });
}
