import {
  CommitImportSchema,
  ImportBatchPageSchema,
  ImportBatchSchema,
  ImportMappingListSchema,
  ImportRowPageSchema,
  PreviewImportSchema,
  PROBLEM_CODES,
  SaveImportMappingSchema,
  type ImportBatch,
  type ImportMapping,
  type ImportRow,
} from "@iuno/contracts";
import { planImport, readImportFile, type LedgerEntry } from "@iuno/domain/imports";
import { http, HttpResponse, type HttpHandler } from "msw";
import { fixture, moneyMarketFund } from "./fixtures";
import { invalid, problem, readMutation, rejectMissingKey } from "./problems";

const AT = "2026-12-22T03:00:00.000Z";

/** Checks files with the rules of the real API, against `ledger`. */
export function importHandlers({ ledger = [], history = [], mappings = [] }: { ledger?: LedgerEntry[]; history?: ImportBatch[]; mappings?: ImportMapping[] } = {}) {
  const state = { history: [...history], mappings: [...mappings], previews: new Map<string, { batch: ImportBatch; rows: ImportRow[] }>() };
  const missing = (request: Request) => problem(request, 404, PROBLEM_CODES.resourceNotFound, "Impor tidak ditemukan.");

  const handlers: HttpHandler[] = [
    http.post("*/v1/imports/transactions/preview", async ({ request }) => {
      const input = await readMutation(request, PreviewImportSchema);
      if (input instanceof Response) return input;
      const file = readImportFile(input.content, input.format);
      if (file.problems) return invalid(request, file.problems.map(({ field, message }) => ({ path: field === null ? ["body", "content"] : ["body", "format", "columns", field], code: "custom", message })));
      const rows = planImport({ rows: file.rows, catalog: [moneyMarketFund], ledger, now: new Date(AT) }) as ImportRow[];
      const count = (status: ImportRow["status"]) => rows.filter((row) => row.status === status).length;
      const batch = fixture(ImportBatchSchema, {
        id: crypto.randomUUID(),
        fileName: input.fileName,
        status: "previewed",
        format: input.format,
        counts: { total: rows.length, valid: count("valid"), duplicate: count("duplicate"), error: count("error") },
        importedCount: null,
        createdAt: AT,
        expiresAt: "2026-12-23T03:00:00.000Z",
        committedAt: null,
        rolledBackAt: null,
      });
      state.previews.set(batch.id, { batch, rows });
      return HttpResponse.json(batch, { status: 201 });
    }),
    http.post("*/v1/imports/transactions/commit", async ({ request }) => {
      const input = await readMutation(request, CommitImportSchema);
      if (input instanceof Response) return input;
      const preview = state.previews.get(input.importId);
      if (!preview) return missing(request);
      const importedCount = preview.rows.filter(({ rowNumber, status }) => status === "valid" ? !input.skipRows.includes(rowNumber) : input.includeDuplicates.includes(rowNumber)).length;
      const batch = fixture(ImportBatchSchema, { ...preview.batch, status: "committed", importedCount, expiresAt: null, committedAt: AT });
      state.history.unshift(batch);
      return HttpResponse.json(batch);
    }),
    http.post("*/v1/imports/mappings", async ({ request }) => {
      const input = await readMutation(request, SaveImportMappingSchema);
      if (input instanceof Response) return input;
      const saved = { ...input, id: crypto.randomUUID(), updatedAt: AT };
      state.mappings = [...state.mappings.filter(({ source }) => source !== input.source), saved];
      return HttpResponse.json(saved);
    }),
    http.get("*/v1/imports/mappings", () => HttpResponse.json(fixture(ImportMappingListSchema, { items: state.mappings }))),
    http.delete("*/v1/imports/mappings/:id", ({ request, params }) => {
      const rejected = rejectMissingKey(request);
      if (rejected) return rejected;
      state.mappings = state.mappings.filter(({ id }) => id !== params.id);
      return new HttpResponse(null, { status: 204 });
    }),
    http.post("*/v1/imports/:id/rollback", ({ request, params }) => {
      const rejected = rejectMissingKey(request);
      if (rejected) return rejected;
      const index = state.history.findIndex(({ id }) => id === params.id);
      const found = state.history[index];
      if (!found) return missing(request);
      const batch = fixture(ImportBatchSchema, { ...found, status: "rolled_back", rolledBackAt: AT });
      state.history[index] = batch;
      return HttpResponse.json(batch);
    }),
    http.get("*/v1/imports/:id/rows", ({ request, params }) => {
      const preview = state.previews.get(String(params.id));
      if (!preview) return missing(request);
      const query = new URL(request.url).searchParams;
      const [status, start, limit] = [query.get("status"), Number(query.get("cursor") ?? 0), Number(query.get("limit") ?? 100)];
      const found = preview.rows.filter((row) => status === null || row.status === status);
      const hasNextPage = start + limit < found.length;
      return HttpResponse.json(fixture(ImportRowPageSchema, { items: found.slice(start, start + limit), pageInfo: { nextCursor: hasNextPage ? String(start + limit) : null, hasNextPage } }));
    }),
    http.get("*/v1/imports", () => HttpResponse.json(fixture(ImportBatchPageSchema, { items: state.history, pageInfo: { nextCursor: null, hasNextPage: false } }))),
  ];
  return { handlers, state };
}
