import type { CreatePortfolioTransaction, PortfolioTransaction } from "@iuno/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { IunoApiError } from "@/lib/api/client";
import {
  createPortfolioTransaction,
  getPortfolioSummary,
  getPortfolioTransactions,
  replacePortfolioTransaction,
  voidPortfolioTransaction,
} from "@/lib/api/portfolio";
import { instrumentKeys } from "./instruments";

export const portfolioKeys = {
  all: ["portfolio"] as const,
  summary: () => [...portfolioKeys.all, "summary"] as const,
  transactions: () => [...portfolioKeys.all, "transactions"] as const,
};

export const usePortfolioSummary = () => useQuery({ queryKey: portfolioKeys.summary(), queryFn: getPortfolioSummary });
export const usePortfolioTransactions = () => useQuery({ queryKey: portfolioKeys.transactions(), queryFn: getPortfolioTransactions });

/** The ledger on screen is behind, or the change may have been saved after all. */
function ledgerMayDiffer(error: unknown) {
  return error instanceof IunoApiError && ([404, 409, 412].includes(error.status) || error.code === "TIMEOUT" || error.code === "INVALID_RESPONSE");
}

/** One key per intended change: keep it when sending the same change again. */
type Keyed = { idempotencyKey: string };

/** Records a transaction, or corrects `editing`. */
export function useSaveTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ editing, input, idempotencyKey }: Keyed & { editing: PortfolioTransaction | null; input: CreatePortfolioTransaction }) =>
      editing === null ? createPortfolioTransaction(input, idempotencyKey) : replacePortfolioTransaction(editing, input, idempotencyKey),
    onSuccess: (_saved, { input }) => {
      void queryClient.invalidateQueries({ queryKey: portfolioKeys.all });
      if (input.instrument) void queryClient.invalidateQueries({ queryKey: instrumentKeys.all });
    },
    onError: (error) => { if (ledgerMayDiffer(error)) void queryClient.invalidateQueries({ queryKey: portfolioKeys.all }); },
  });
}

export function useVoidTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ entry, idempotencyKey }: Keyed & { entry: PortfolioTransaction }) => voidPortfolioTransaction(entry, idempotencyKey),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: portfolioKeys.all }),
    onError: (error) => { if (ledgerMayDiffer(error)) void queryClient.invalidateQueries({ queryKey: portfolioKeys.all }); },
  });
}
