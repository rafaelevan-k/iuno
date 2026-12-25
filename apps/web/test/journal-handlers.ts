import { JournalEntrySchema, JournalPageSchema, JournalQuerySchema, PROBLEM_CODES, type JournalEntry, type SyncOperationResult, type WriteJournalEntry } from "@iuno/contracts";
import { http, HttpResponse, type HttpHandler } from "msw";
import { fixture } from "./fixtures";
import { problem, rejectMissingKey } from "./problems";
import { batchHandler, failure } from "./sync-server";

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
  const done = new Map<string, SyncOperationResult>();
  const save = batchHandler((operation) => {
    const { id, entity, entityId } = operation;
    if (entity !== "journal_entry") return undefined;
    const answer = (version: number): SyncOperationResult => {
      const result: SyncOperationResult = { id, status: "completed", outcome: "applied", entityId, version };
      done.set(id, result);
      return result;
    };
    const earlier = done.get(id);
    if (earlier) return earlier;
    if (operation.operation === "create") {
      state.entries.unshift(makeEntry({ ...contentOf(operation.data), id: entityId, createdAt: "2026-12-24T03:00:00.000Z", updatedAt: "2026-12-24T03:00:00.000Z" }));
      return answer(1);
    }
    const entry = state.entries.find((candidate) => candidate.id === entityId);
    if (!entry) return failure(id, PROBLEM_CODES.resourceNotFound, "Entri jurnal ini tidak ditemukan.");
    const base = "version" in operation.base ? { version: operation.base.version } : done.get(operation.base.operationId);
    if (state.removed.has(entityId) || base === undefined || !("version" in base) || base.version !== entry.version) return { id, status: "conflict", entityId };
    const version = entry.version + 1;
    if (operation.operation === "delete") {
      state.removed.add(entityId);
      store({ ...entry, version });
    } else store(fixture(JournalEntrySchema, { ...entry, ...contentOf(operation.data), version, updatedAt: "2026-12-24T04:00:00.000Z" }));
    return answer(version);
  });

  const handlers: HttpHandler[] = [
    http.get("*/v1/journal", ({ request }) => {
      const { search, emotion, instrumentId, cursor, limit } = JournalQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
      const part = search?.toLowerCase();
      const matching = visible().filter((entry) =>
        (part === undefined || `${entry.thesis}\n${entry.expectation ?? ""}`.toLowerCase().includes(part))
        && (emotion === undefined || entry.emotion === emotion)
        && (instrumentId === undefined || entry.instrument?.id === instrumentId));
      const start = Number(cursor ?? 0);
      const hasNextPage = matching.length > start + limit;
      return HttpResponse.json(fixture(JournalPageSchema, { items: matching.slice(start, start + limit), pageInfo: { hasNextPage, nextCursor: hasNextPage ? String(start + limit) : null } }));
    }),
    http.get("*/v1/journal/:id", ({ request, params }) => {
      const entry = visible().find(({ id }) => id === params.id);
      return entry ? HttpResponse.json(entry) : problem(request, 404, PROBLEM_CODES.resourceNotFound, "Entri jurnal ini tidak ditemukan.");
    }),
    save,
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
