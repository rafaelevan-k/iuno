import {
  MAX_PAGE_SIZE,
  PortfolioSummarySchema,
  PortfolioTransactionListSchema,
  PortfolioTransactionSchema,
  type CreatePortfolioTransaction,
  type PortfolioTransaction,
  type ReplacePortfolioTransaction,
} from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

const TRANSACTIONS = "/v1/portfolio/transactions";

type VersionedEntry = Pick<PortfolioTransaction, "id" | "version">;

export const getPortfolioSummary = () => apiRequest("/v1/portfolio/summary", PortfolioSummarySchema);

export const getPortfolioTransactions = async () => (await apiRequest(`${TRANSACTIONS}?limit=${MAX_PAGE_SIZE}`, PortfolioTransactionListSchema)).items;

export const createPortfolioTransaction = (input: CreatePortfolioTransaction, idempotencyKey: string) =>
  apiRequest(TRANSACTIONS, PortfolioTransactionSchema, { method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(input) });

export const replacePortfolioTransaction = (entry: VersionedEntry, input: ReplacePortfolioTransaction, idempotencyKey: string) =>
  apiRequest(`${TRANSACTIONS}/${entry.id}`, PortfolioTransactionSchema, { method: "PUT", headers: mutationHeaders(idempotencyKey, entry.version), body: JSON.stringify(input) });

export const voidPortfolioTransaction = (entry: VersionedEntry, idempotencyKey: string) =>
  apiRequest<void>(`${TRANSACTIONS}/${entry.id}`, null, { method: "DELETE", headers: mutationHeaders(idempotencyKey, entry.version) });
