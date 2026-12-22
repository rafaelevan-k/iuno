import type {
  CreatePortfolioTransaction,
  PortfolioInstrument,
  PortfolioSummary,
  PortfolioTransaction,
  ProblemDetails,
  ReplacePortfolioTransaction,
} from "@iuno/contracts";

const API_URL = (process.env.NEXT_PUBLIC_IUNO_API_URL ?? "http://localhost:3001").replace(/\/$/, "");

export class IunoApiError extends Error {
  constructor(message: string, readonly status: number, readonly problem?: ProblemDetails) {
    super(message);
    this.name = "IunoApiError";
  }
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        Accept: "application/json, application/problem+json",
        ...(init?.body === undefined ? {} : { "Content-Type": "application/json" }),
        ...init?.headers,
      },
      cache: "no-store",
    });
  } catch {
    throw new IunoApiError("API Iuno belum dapat dijangkau. Pastikan backend berjalan lalu coba lagi.", 0);
  }

  if (!response.ok) {
    let problem: ProblemDetails | undefined;
    try {
      problem = await response.json() as ProblemDetails;
    } catch {
      // Avoid exposing an unstructured server response.
    }
    throw new IunoApiError(
      problem?.detail ?? "Perubahan belum dapat disimpan. Coba lagi beberapa saat.",
      response.status,
      problem,
    );
  }

  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const getPortfolioSummary = () => apiRequest<PortfolioSummary>("/v1/portfolio/summary");
export async function getPortfolioTransactions() {
  return (await apiRequest<{ items: PortfolioTransaction[] }>("/v1/portfolio/transactions?limit=100")).items;
}
export async function getPortfolioInstruments() {
  return (await apiRequest<{ items: PortfolioInstrument[] }>("/v1/instruments")).items;
}
export const createPortfolioTransaction = (input: CreatePortfolioTransaction) =>
  apiRequest<PortfolioTransaction>("/v1/portfolio/transactions", { method: "POST", body: JSON.stringify(input) });
export const replacePortfolioTransaction = (id: string, input: ReplacePortfolioTransaction) =>
  apiRequest<PortfolioTransaction>(`/v1/portfolio/transactions/${id}`, { method: "PUT", body: JSON.stringify(input) });
export const voidPortfolioTransaction = (id: string) =>
  apiRequest<void>(`/v1/portfolio/transactions/${id}`, { method: "DELETE" });

export type {
  CreatePortfolioTransaction,
  PortfolioInstrument,
  PortfolioSummary,
  PortfolioTransaction,
  ReplacePortfolioTransaction,
};
