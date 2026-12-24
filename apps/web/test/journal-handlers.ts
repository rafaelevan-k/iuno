import { JournalEntrySchema, JournalPageSchema, JournalQuerySchema, PROBLEM_CODES, WriteJournalEntrySchema, type JournalEntry, type WriteJournalEntry } from "@iuno/contracts";
import { http, HttpResponse, type HttpHandler } from "msw";
import { todayInJakarta } from "@/lib/format";
import { fixture } from "./fixtures";
import { problem, readMutation, rejectMissingKey } from "./problems";

export const makeEntry = (overrides: Partial<JournalEntry> = {}): JournalEntry => fixture(JournalEntrySchema, {
  id: crypto.randomUUID(), version: 1, thesis: "Menambah dana darurat dulu.", expectation: null, emotion: null, reviewOn: null, instrument: null, transaction: null, recommendation: null,
  aiAllowed: false, createdAt: "2026-12-20T03:00:00.000Z", updatedAt: "2026-12-20T03:00:00.000Z", ...overrides,
});

type Linked = Pick<JournalEntry, "instrument" | "transaction" | "recommendation">;

/** `linked` is what new links can point at. `state` shows what is stored; removed entries stay in it, as in the API. */
export function journalHandlers(initial: JournalEntry[] = [], linked: Partial<Linked>[] = []) {
  const state = { entries: [...initial], removed: new Set<string>() };
  const visible = () => state.entries.filter(({ id }) => !state.removed.has(id));
  const find = <Name extends keyof Linked>(name: Name, id: string | null): Linked[Name] =>
    id === null ? null : [...state.entries, ...linked].map((entry) => entry[name]).find((item) => item?.id === id) ?? null;
  const contentOf = ({ instrumentId, transactionId, recommendationId, ...rest }: WriteJournalEntry) =>
    ({ ...rest, instrument: find("instrument", instrumentId), transaction: find("transaction", transactionId), recommendation: find("recommendation", recommendationId) });
  const store = (changed: JournalEntry) => { state.entries = state.entries.map((entry) => entry.id === changed.id ? changed : entry); };
  const receipt = ({ id, version }: JournalEntry, status = 200) => HttpResponse.json({ id, version }, { status });
  function current(request: Request, id: unknown): JournalEntry | Response {
    const entry = visible().find((candidate) => candidate.id === id);
    if (!entry) return problem(request, 404, PROBLEM_CODES.resourceNotFound, "Entri jurnal ini tidak ditemukan.");
    return request.headers.get("If-Match") === `"${entry.version}"` ? entry : problem(request, 412, PROBLEM_CODES.preconditionFailed, "Data ini sudah diubah dari tempat lain.");
  }
  const created = new Map<string, JournalEntry>();

  const handlers: HttpHandler[] = [
    http.get("*/v1/journal", ({ request }) => {
      const { search, emotion, instrumentId, review, cursor, limit } = JournalQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
      const part = search?.toLowerCase();
      const matching = visible().filter((entry) =>
        (part === undefined || `${entry.thesis}\n${entry.expectation ?? ""}`.toLowerCase().includes(part))
        && (emotion === undefined || entry.emotion === emotion)
        && (instrumentId === undefined || entry.instrument?.id === instrumentId)
        && (review === "all" || (entry.reviewOn !== null && entry.reviewOn <= todayInJakarta())));
      const start = Number(cursor ?? 0);
      const hasNextPage = matching.length > start + limit;
      return HttpResponse.json(fixture(JournalPageSchema, { items: matching.slice(start, start + limit), pageInfo: { hasNextPage, nextCursor: hasNextPage ? String(start + limit) : null } }));
    }),
    http.get("*/v1/journal/:id", ({ request, params }) => {
      const entry = visible().find(({ id }) => id === params.id);
      return entry ? HttpResponse.json(entry) : problem(request, 404, PROBLEM_CODES.resourceNotFound, "Entri jurnal ini tidak ditemukan.");
    }),
    http.post("*/v1/journal", async ({ request }) => {
      const input = await readMutation(request, WriteJournalEntrySchema);
      if (input instanceof Response) return input;
      const key = request.headers.get("Idempotency-Key")!;
      const entry = created.get(key) ?? makeEntry({ ...contentOf(input), createdAt: "2026-12-24T03:00:00.000Z", updatedAt: "2026-12-24T03:00:00.000Z" });
      if (!created.has(key)) state.entries.unshift(entry);
      created.set(key, entry);
      return receipt(entry, 201);
    }),
    http.put("*/v1/journal/:id", async ({ request, params }) => {
      const input = await readMutation(request, WriteJournalEntrySchema);
      if (input instanceof Response) return input;
      const entry = current(request, params.id);
      if (entry instanceof Response) return entry;
      const changed = fixture(JournalEntrySchema, { ...entry, ...contentOf(input), version: entry.version + 1, updatedAt: "2026-12-24T04:00:00.000Z" });
      store(changed);
      return receipt(changed);
    }),
    http.delete("*/v1/journal/:id", ({ request, params }) => {
      const entry = rejectMissingKey(request) ?? current(request, params.id);
      if (entry instanceof Response) return entry;
      state.removed.add(entry.id);
      return new HttpResponse(null, { status: 204 });
    }),
    http.post("*/v1/journal/:id/restore", ({ request, params }) => {
      const rejected = rejectMissingKey(request);
      if (rejected) return rejected;
      const entry = state.entries.find(({ id }) => id === params.id);
      if (!entry) return problem(request, 404, PROBLEM_CODES.resourceNotFound, "Entri jurnal ini tidak ditemukan.");
      state.removed.delete(entry.id);
      store({ ...entry, version: entry.version + 1 });
      return receipt({ ...entry, version: entry.version + 1 });
    }),
  ];
  return { state, handlers, change: store };
}
