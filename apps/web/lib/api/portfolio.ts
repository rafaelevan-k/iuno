import {
  PortfolioContributionsSchema,
  PortfolioPerformanceSchema,
  PortfolioSummarySchema,
  PortfolioTransactionDetailSchema,
  PortfolioTransactionPageSchema,
  type CursorPage,
  type PerformancePeriod,
  type PortfolioTransaction,
  type PortfolioTransactionQuery,
} from "@iuno/contracts";
import { apiRequest } from "./client";

const TRANSACTIONS = "/v1/portfolio/transactions";

/** As it is now, or as it was at `asOf`. */
export const getPortfolioSummary = (asOf?: string) => apiRequest(`/v1/portfolio/summary${asOf ? `?${new URLSearchParams({ asOf })}` : ""}`, PortfolioSummarySchema);

/** The value of every day of the period, and what it earned without the deposits. */
export const getPortfolioPerformance = (period: PerformancePeriod) => apiRequest(`/v1/portfolio/performance?${new URLSearchParams({ period })}`, PortfolioPerformanceSchema);

/** The deposits of the last twelve months. */
export const getPortfolioContributions = () => apiRequest("/v1/portfolio/contributions", PortfolioContributionsSchema);

type TransactionListQuery = Partial<Omit<PortfolioTransactionQuery, "type"> & { type: PortfolioTransaction["type"] }>;

/** Newest first. The next page starts at the cursor of the one before. */
export function getPortfolioTransactions(filters: TransactionListQuery): Promise<CursorPage<PortfolioTransaction>> {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) if (value !== undefined) query.set(name, String(value));
  return apiRequest(`${TRANSACTIONS}?${query}`, PortfolioTransactionPageSchema);
}

export const getPortfolioTransaction = (id: string) => apiRequest(`${TRANSACTIONS}/${id}`, PortfolioTransactionDetailSchema);
