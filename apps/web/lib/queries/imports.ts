import type { CommitImport, ImportRowStatus, PreviewImport, SaveImportMapping } from "@iuno/contracts";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  commitImport,
  deleteImportMapping,
  getImportMappings,
  getImportRows,
  getImports,
  previewImport,
  rollBackImport,
  saveImportMapping,
} from "@/lib/api/imports";
import { instrumentKeys } from "./instruments";
import { ledgerMayDiffer, refreshLedger } from "./portfolio";

export const importKeys = {
  all: ["imports"] as const,
  history: () => [...importKeys.all, "history"] as const,
  mappings: () => [...importKeys.all, "mappings"] as const,
  rows: (id: string, status: ImportRowStatus | undefined) => [...importKeys.all, "rows", id, status] as const,
};

const HISTORY_SIZE = 10;
const ROWS_PER_PAGE = 50;

export const useImportHistory = () =>
  useInfiniteQuery({
    queryKey: importKeys.history(),
    queryFn: ({ pageParam }) => getImports({ limit: HISTORY_SIZE, cursor: pageParam ?? null }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: ({ pageInfo }) => pageInfo.nextCursor ?? undefined,
  });

export const useImportRows = (id: string, status: ImportRowStatus | undefined) =>
  useInfiniteQuery({
    queryKey: importKeys.rows(id, status),
    queryFn: ({ pageParam }) => getImportRows(id, { status, cursor: pageParam, limit: ROWS_PER_PAGE }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: ({ pageInfo }) => pageInfo.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });

export const useImportMappings = () => useQuery({ queryKey: importKeys.mappings(), queryFn: getImportMappings });

/** One key per intended change: keep it when sending the same change again. */
type Keyed = { idempotencyKey: string };

export const usePreviewImport = () => useMutation({ mutationFn: ({ input, idempotencyKey }: Keyed & { input: PreviewImport }) => previewImport(input, idempotencyKey) });

/** What an import changes: the ledger, perhaps the catalog, and the list of imports. */
function useRefresh() {
  const queryClient = useQueryClient();
  return () => {
    refreshLedger(queryClient);
    void queryClient.invalidateQueries({ queryKey: instrumentKeys.all });
    void queryClient.invalidateQueries({ queryKey: importKeys.history() });
  };
}

export function useCommitImport() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: Keyed & { input: CommitImport }) => commitImport(input, idempotencyKey),
    onSuccess: refresh,
    onError: (error) => { if (ledgerMayDiffer(error)) refresh(); },
  });
}

export function useRollBackImport() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, idempotencyKey }: Keyed & { id: string }) => rollBackImport(id, idempotencyKey),
    onSuccess: refresh,
    onError: (error) => { if (ledgerMayDiffer(error)) refresh(); },
  });
}

export function useSaveImportMapping() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: Keyed & { input: SaveImportMapping }) => saveImportMapping(input, idempotencyKey),
    onSettled: () => queryClient.invalidateQueries({ queryKey: importKeys.mappings() }),
  });
}

export function useDeleteImportMapping() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, idempotencyKey }: Keyed & { id: string }) => deleteImportMapping(id, idempotencyKey),
    onSettled: () => queryClient.invalidateQueries({ queryKey: importKeys.mappings() }),
  });
}
