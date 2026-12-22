import {
  PriceImportPreviewSchema,
  PriceImportResultSchema,
  PriceSnapshotPageSchema,
  PriceSnapshotSchema,
  type CommitPriceImport,
  type PreviewPriceImport,
  type PriceSnapshot,
  type PriceSnapshotPage,
  type RecordPrice,
} from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

const post = (idempotencyKey: string, body: object): RequestInit => ({ method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(body) });

/** Every price since `from`, newest first, without the ones that were corrected later. */
export async function getPriceHistory(instrumentId: string, from: string | undefined): Promise<PriceSnapshot[]> {
  const prices: PriceSnapshot[] = [];
  let cursor: string | undefined;
  do {
    const query = new URLSearchParams({ limit: "500", ...(from ? { from } : {}), ...(cursor ? { cursor } : {}) });
    const page: PriceSnapshotPage = await apiRequest(`/v1/instruments/${instrumentId}/prices?${query}`, PriceSnapshotPageSchema);
    prices.push(...page.items);
    cursor = page.pageInfo.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return prices;
}

export const recordPrice = (input: RecordPrice, idempotencyKey: string) => apiRequest("/v1/market-snapshots", PriceSnapshotSchema, post(idempotencyKey, input));

/** Only reads the file, so there is nothing that could happen twice. */
export const previewPriceImport = (input: PreviewPriceImport) => apiRequest("/v1/imports/prices/preview", PriceImportPreviewSchema, post(crypto.randomUUID(), input));

export const commitPriceImport = (input: CommitPriceImport, idempotencyKey: string) => apiRequest("/v1/imports/prices/commit", PriceImportResultSchema, post(idempotencyKey, input));
