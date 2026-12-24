import type { JournalEntry, WriteJournalEntry } from "@iuno/contracts";
import { keepPreviousData, skipToken, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createJournalEntry, getJournalEntry, getJournalPage, removeJournalEntry, replaceJournalEntry, restoreJournalEntry } from "@/lib/api/journal";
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
type Keyed<Input> = Input & { idempotencyKey: string };

/** After a failure too: what is on screen may be outdated. */
function useRefreshJournal() {
  const queryClient = useQueryClient();
  return () => refreshJournal(queryClient);
}

/** Adds an entry, or replaces everything in `entry`. */
export function useSaveEntry() {
  const refresh = useRefreshJournal();
  return useMutation({
    mutationFn: ({ entry, input, idempotencyKey }: Keyed<{ entry: Pick<JournalEntry, "id" | "version"> | null; input: WriteJournalEntry }>) =>
      entry === null ? createJournalEntry(input, idempotencyKey) : replaceJournalEntry(entry, input, idempotencyKey),
    // Waits, so the list has the entry when the form closes.
    onSettled: refresh,
  });
}

export function useRemoveEntry() {
  const refresh = useRefreshJournal();
  return useMutation({ mutationFn: ({ entry, idempotencyKey }: Keyed<{ entry: JournalEntry }>) => removeJournalEntry(entry, idempotencyKey), onSettled: refresh });
}

export function useRestoreEntry() {
  const refresh = useRefreshJournal();
  return useMutation({ mutationFn: ({ id, idempotencyKey }: Keyed<{ id: string }>) => restoreJournalEntry(id, idempotencyKey), onSettled: refresh });
}

/** The newest version, for a form that turned out to be outdated. */
export function useLatestEntry() {
  const queryClient = useQueryClient();
  return (id: string) => queryClient.fetchQuery({ queryKey: journalKeys.one(id), queryFn: () => getJournalEntry(id), staleTime: 0 });
}
