import {
  ImportBatchPageSchema,
  ImportBatchSchema,
  ImportMappingListSchema,
  ImportMappingSchema,
  ImportRowPageSchema,
  type CommitImport,
  type ImportRow,
  type ImportRowStatus,
  type PreviewImport,
  type SaveImportMapping,
} from "@iuno/contracts";
import { apiRequest, mutationHeaders, pagePath } from "./client";

const IMPORTS = "/v1/imports";
const post = (idempotencyKey: string, body?: object): RequestInit =>
  ({ method: "POST", headers: mutationHeaders(idempotencyKey), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

/** A plain link: the browser saves the file. */
export const IMPORT_TEMPLATE_URL = `/api${IMPORTS}/transactions/template`;

export const previewImport = (input: PreviewImport, idempotencyKey: string) =>
  apiRequest(`${IMPORTS}/transactions/preview`, ImportBatchSchema, post(idempotencyKey, input));

export const commitImport = (input: CommitImport, idempotencyKey: string) =>
  apiRequest(`${IMPORTS}/transactions/commit`, ImportBatchSchema, post(idempotencyKey, input));

export const rollBackImport = (id: string, idempotencyKey: string) =>
  apiRequest(`${IMPORTS}/${id}/rollback`, ImportBatchSchema, post(idempotencyKey));

export const getImports = (page: { cursor?: string | null; limit: number }) => apiRequest(pagePath(IMPORTS, page), ImportBatchPageSchema);

type RowQuery = { status?: ImportRowStatus | undefined; cursor?: string | undefined; limit: number };

export function getImportRows(id: string, { status, cursor, limit }: RowQuery) {
  const query = new URLSearchParams({ limit: String(limit), ...(status ? { status } : {}), ...(cursor ? { cursor } : {}) });
  return apiRequest(`${IMPORTS}/${id}/rows?${query}`, ImportRowPageSchema);
}

/** Every row with this status, however many pages that takes. */
export async function getAllImportRows(id: string, status: ImportRowStatus): Promise<ImportRow[]> {
  const rows: ImportRow[] = [];
  let cursor: string | undefined;
  do {
    const page = await getImportRows(id, { status, cursor, limit: 500 });
    rows.push(...page.items);
    cursor = page.pageInfo.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return rows;
}

export const getImportMappings = async () => (await apiRequest(`${IMPORTS}/mappings`, ImportMappingListSchema)).items;

export const saveImportMapping = (input: SaveImportMapping, idempotencyKey: string) =>
  apiRequest(`${IMPORTS}/mappings`, ImportMappingSchema, post(idempotencyKey, input));

export const deleteImportMapping = (id: string, idempotencyKey: string) =>
  apiRequest<void>(`${IMPORTS}/mappings/${id}`, null, { method: "DELETE", headers: mutationHeaders(idempotencyKey) });
