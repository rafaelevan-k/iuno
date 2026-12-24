import {
  BehaviorSignalPageSchema,
  BehaviorSignalQuerySchema,
  BehaviorSignalReceiptSchema,
  BehaviorSignalSchema,
  CorrectBehaviorSignalSchema,
  PROBLEM_CODES,
  ReplaceSettingsSchema,
  type BehaviorEvidence,
  type BehaviorSignal,
  type Settings,
} from "@iuno/contracts";
import { http, HttpResponse, type HttpHandler } from "msw";
import { fixture, moneyMarketFund } from "./fixtures";
import { problem, readMutation, rejectMissingKey } from "./problems";
import { makeSettings } from "./recommendation-handlers";

const { id, assetClass, symbol, name } = moneyMarketFund;
const happenedAt = "2026-12-24T04:00:00.000Z";
/** Fewer cases than this are no pattern. */
const ENOUGH = 2;

type Evidence<Kind extends BehaviorEvidence["kind"]> = Extract<BehaviorEvidence, { kind: Kind }>;

export const purchaseAfterRise = (date: string, overrides: Partial<Evidence<"purchase_after_rise">> = {}): BehaviorEvidence =>
  ({ kind: "purchase_after_rise", key: `purchase:${date}`, counts: true, date, transactionId: crypto.randomUUID(), instrument: { id, assetClass, symbol, name }, risePercent: "18.5", journalEntryId: null, recommendationId: null, ...overrides });

export const makeSignal = (overrides: Partial<BehaviorSignal> = {}): BehaviorSignal => fixture(BehaviorSignalSchema, {
  id: crypto.randomUUID(), version: 1, type: "fomo", summary: "Dua pembelianmu terjadi tak lama setelah harganya naik tajam.", suggestion: "Tunggu sehari sebelum membeli.", effect: "Rekomendasi membeli memberi jeda 24 jam.",
  confidence: "medium", status: "active", note: null, isInForce: true, evidence: [purchaseAfterRise("2026-11-10"), purchaseAfterRise("2026-12-01")], detectedAt: "2026-12-20T03:00:00.000Z", updatedAt: "2026-12-20T03:00:00.000Z", ...overrides,
});

/** Answers as the API does. `state` shows what is stored; `change` replaces a pattern from somewhere else. */
export function behaviorHandlers({ signals = [], settings = makeSettings() }: { signals?: BehaviorSignal[]; settings?: Settings } = {}) {
  const state = { signals: [...signals], settings };
  const change = (changed: BehaviorSignal) => { state.signals = state.signals.map((signal) => signal.id === changed.id ? changed : signal); };
  function current(request: Request, wanted: unknown): BehaviorSignal | Response {
    const signal = state.signals.find((candidate) => candidate.id === wanted);
    if (!signal) return problem(request, 404, PROBLEM_CODES.resourceNotFound, "Pola ini tidak ditemukan.");
    return request.headers.get("If-Match") === `"${signal.version}"` ? signal : problem(request, 412, PROBLEM_CODES.preconditionFailed, "Data ini sudah diubah dari tempat lain.");
  }
  function save(signal: BehaviorSignal, changes: Partial<BehaviorSignal>) {
    const changed = { ...signal, ...changes, version: signal.version + 1, updatedAt: happenedAt };
    const isInForce = changed.status !== "dismissed" && state.settings.behaviorSignals[changed.type] && changed.evidence.filter(({ counts }) => counts).length >= ENOUGH;
    const saved = fixture(BehaviorSignalSchema, { ...changed, isInForce, effect: isInForce ? makeSignal().effect : null });
    change(saved);
    return HttpResponse.json(BehaviorSignalReceiptSchema.strip().parse(saved));
  }

  const handlers: HttpHandler[] = [
    http.get("*/v1/settings", () => HttpResponse.json(state.settings)),
    http.put("*/v1/settings", async ({ request }) => {
      const input = await readMutation(request, ReplaceSettingsSchema);
      if (input instanceof Response) return input;
      if (request.headers.get("If-Match") !== `"${state.settings.version}"`) return problem(request, 412, PROBLEM_CODES.preconditionFailed, "Data ini sudah diubah dari tempat lain.");
      state.settings = makeSettings({ ...input, version: state.settings.version + 1, updatedAt: happenedAt });
      // What is off is over at once. What is switched on is looked for in the background.
      state.signals = state.signals.map((signal) => state.settings.behaviorSignals[signal.type] ? signal : { ...signal, isInForce: false, effect: null });
      return HttpResponse.json(state.settings);
    }),
    http.get("*/v1/behavior/signals", ({ request }) => {
      const { status, cursor, limit } = BehaviorSignalQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
      const matching = state.signals.filter(({ isInForce }) => status === "all" || isInForce);
      const start = Number(cursor ?? 0);
      const hasNextPage = matching.length > start + limit;
      return HttpResponse.json(fixture(BehaviorSignalPageSchema, { items: matching.slice(start, start + limit), pageInfo: { hasNextPage, nextCursor: hasNextPage ? String(start + limit) : null } }));
    }),
    ...(["confirm", "dismiss"] as const).map((answer) => http.post(`*/v1/behavior/signals/:id/${answer}`, ({ request, params }) => {
      const signal = rejectMissingKey(request) ?? current(request, params.id);
      return signal instanceof Response ? signal : save(signal, { status: answer === "confirm" ? "confirmed" : "dismissed" });
    })),
    http.put("*/v1/behavior/signals/:id/correction", async ({ request, params }) => {
      const input = await readMutation(request, CorrectBehaviorSignalSchema);
      if (input instanceof Response) return input;
      const signal = current(request, params.id);
      if (signal instanceof Response) return signal;
      return save(signal, { status: input.excludedEvidence.length === 0 && input.note === null ? "active" : "corrected", note: input.note, evidence: signal.evidence.map((item) => ({ ...item, counts: !input.excludedEvidence.includes(item.key) })) });
    }),
    http.delete("*/v1/behavior/signals/:id", ({ request, params }) => {
      const signal = rejectMissingKey(request) ?? current(request, params.id);
      if (signal instanceof Response) return signal;
      state.signals = state.signals.filter((candidate) => candidate !== signal);
      return new HttpResponse(null, { status: 204 });
    }),
  ];
  return { state, handlers, change };
}
