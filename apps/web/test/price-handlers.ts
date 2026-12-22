import {
  CommitPriceImportSchema,
  PreviewPriceImportSchema,
  PriceHistoryQuerySchema,
  PriceImportPreviewSchema,
  PriceImportResultSchema,
  PriceSnapshotPageSchema,
  PriceSnapshotSchema,
  PROBLEM_CODES,
  RecordPriceSchema,
  type CommitPriceImport,
  type Instrument,
  type PreviewPriceImport,
  type PriceImportPreview,
  type PriceSnapshot,
  type RecordPrice,
  type ValidationIssue,
} from "@iuno/contracts";
import { http, HttpResponse, type HttpHandler } from "msw";
import { fixture } from "./fixtures";
import { invalid, problem, readMutation } from "./problems";

export function makePrice(instrumentId: string, date: string, unitPrice: string, overrides: Partial<PriceSnapshot> = {}): PriceSnapshot {
  return fixture(PriceSnapshotSchema, { id: crypto.randomUUID(), instrumentId, date, unitPrice, adjustedUnitPrice: unitPrice, source: "Situs manajer investasi", quality: "valid", warnings: [], version: 1, receivedAt: `${date}T11:00:00.000Z`, ...overrides });
}

type Options = {
  /** Newest first, as the API answers. */
  history?: PriceSnapshot[];
  /** What the API finds unusual about a price that somebody records. */
  warnings?: (input: RecordPrice) => ValidationIssue[];
  preview?: PriceImportPreview;
  /** Problems with the file as a whole. */
  fileProblems?: (file: PreviewPriceImport) => ValidationIssue[];
};

/** Prices as the API keeps them. Recording one also changes the instrument in `catalog`. */
export function priceHandlers(catalog: { instruments: Instrument[] }, { history = [], warnings = () => [], preview, fileProblems = () => [] }: Options = {}) {
  const state = { history: [...history], recorded: [] as RecordPrice[], previewed: [] as PreviewPriceImport[], committed: [] as CommitPriceImport[] };
  const handlers: HttpHandler[] = [
    http.get("*/v1/instruments/:id/prices", ({ request, params }) => {
      const { from, limit, cursor } = PriceHistoryQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
      const found = state.history.filter((price) => price.instrumentId === params.id && (from === undefined || price.date >= from));
      const start = Number(cursor ?? 0);
      const hasNextPage = start + limit < found.length;
      return HttpResponse.json(fixture(PriceSnapshotPageSchema, { items: found.slice(start, start + limit), pageInfo: { hasNextPage, nextCursor: hasNextPage ? String(start + limit) : null } }));
    }),
    http.post("*/v1/market-snapshots", async ({ request }) => {
      const input = await readMutation(request, RecordPriceSchema);
      if (input instanceof Response) return input;
      const found = warnings(input);
      if (found.length > 0 && !input.acceptWarnings) return problem(request, 409, PROBLEM_CODES.confirmationRequired, "Harga ini perlu dikonfirmasi.", { errors: found });
      const price = makePrice(input.instrumentId, input.date, input.unitPrice, { source: input.source, ...(found.length > 0 ? { quality: "warning", warnings: ["unusual_change"] } : {}) });
      state.recorded.push(input);
      state.history = [price, ...state.history.filter(({ instrumentId, date }) => instrumentId !== input.instrumentId || date !== input.date)].sort((a, b) => b.date.localeCompare(a.date));
      const latest = state.history.find(({ instrumentId }) => instrumentId === input.instrumentId)!;
      catalog.instruments = catalog.instruments.map((item) => item.id === input.instrumentId ? { ...item, price: { unitPrice: latest.unitPrice, asOf: `${latest.date}T09:00:00.000Z`, source: latest.source, quality: latest.quality } } : item);
      return HttpResponse.json(price, { status: 201 });
    }),
    http.post("*/v1/imports/prices/preview", async ({ request }) => {
      const input = await readMutation(request, PreviewPriceImportSchema);
      if (input instanceof Response) return input;
      state.previewed.push(input);
      const problems = fileProblems(input);
      return problems.length > 0 ? invalid(request, problems) : HttpResponse.json(fixture(PriceImportPreviewSchema, preview!));
    }),
    http.post("*/v1/imports/prices/commit", async ({ request }) => {
      const input = await readMutation(request, CommitPriceImportSchema);
      if (input instanceof Response) return input;
      state.committed.push(input);
      const { counts } = preview!;
      const storedCount = counts.valid - input.skipRows.length + input.acceptRows.length;
      return HttpResponse.json(fixture(PriceImportResultSchema, { storedCount, unchangedCount: counts.unchanged, skippedCount: counts.total - counts.unchanged - storedCount }), { status: 201 });
    }),
  ];
  return { state, handlers };
}
