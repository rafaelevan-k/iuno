import {
  MAX_PAGE_SIZE,
  PortfolioSummarySchema,
  PortfolioTransactionPageSchema,
  PortfolioTransactionSchema,
  type CreatePortfolioTransaction,
  type CursorPage,
  type PortfolioTransaction,
  type ReplacePortfolioTransaction,
} from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

const TRANSACTIONS = "/v1/portfolio/transactions";

type VersionedEntry = Pick<PortfolioTransaction, "id" | "version">;

export const getPortfolioSummary = () => apiRequest("/v1/portfolio/summary", PortfolioSummarySchema);

/** The latest ones; with a goal, only what is linked to it. */
export function getPortfolioTransactions(goalId?: string): Promise<CursorPage<PortfolioTransaction>> {
  const query = new URLSearchParams({ limit: String(MAX_PAGE_SIZE), ...(goalId === undefined ? {} : { goalId }) });
  return apiRequest(`${TRANSACTIONS}?${query}`, PortfolioTransactionPageSchema);
}

export const createPortfolioTransaction = (input: CreatePortfolioTransaction, idempotencyKey: string) =>
  apiRequest(TRANSACTIONS, PortfolioTransactionSchema, { method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(input) });

export const replacePortfolioTransaction = (entry: VersionedEntry, input: ReplacePortfolioTransaction, idempotencyKey: string) =>
  apiRequest(`${TRANSACTIONS}/${entry.id}`, PortfolioTransactionSchema, { method: "PUT", headers: mutationHeaders(idempotencyKey, entry.version), body: JSON.stringify(input) });

export const voidPortfolioTransaction = (entry: VersionedEntry, idempotencyKey: string) =>
  apiRequest<void>(`${TRANSACTIONS}/${entry.id}`, null, { method: "DELETE", headers: mutationHeaders(idempotencyKey, entry.version) });
