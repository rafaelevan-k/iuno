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

/** The version the user was looking at, so a newer change is not overwritten. */
type VersionedEntry = Pick<PortfolioTransaction, "id" | "version">;

/**
 * `idempotencyKey` identifies one intended change. Reuse it when the same
 * change is sent again, for example after the connection dropped.
 */
export const createPortfolioTransaction = (input: CreatePortfolioTransaction, idempotencyKey: string) =>
  apiRequest<PortfolioTransaction>("/v1/portfolio/transactions", {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(input),
  });
export const replacePortfolioTransaction = (entry: VersionedEntry, input: ReplacePortfolioTransaction, idempotencyKey: string) =>
  apiRequest<PortfolioTransaction>(`/v1/portfolio/transactions/${entry.id}`, {
    method: "PUT",
    headers: { "Idempotency-Key": idempotencyKey, "If-Match": `"${entry.version}"` },
    body: JSON.stringify(input),
  });
export const voidPortfolioTransaction = (entry: VersionedEntry, idempotencyKey: string) =>
  apiRequest<void>(`/v1/portfolio/transactions/${entry.id}`, {
    method: "DELETE",
    headers: { "Idempotency-Key": idempotencyKey, "If-Match": `"${entry.version}"` },
  });

export type {
  CreatePortfolioTransaction,
  PortfolioInstrument,
  PortfolioSummary,
  PortfolioTransaction,
  ReplacePortfolioTransaction,
};
