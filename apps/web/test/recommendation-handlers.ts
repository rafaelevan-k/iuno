import { CreateRecommendationRequestSchema, PROBLEM_CODES, RecommendationDecisionListSchema, RecommendationDecisionSchema, RecommendationJobSchema, RecommendationListItemSchema, RecommendationPageSchema, RecommendationSchema, RecordDecisionSchema, SettingsSchema, type CreateRecommendationRequest, type Recommendation, type RecommendationDecision, type RecommendationJob, type RecommendationJobEvent, type RecommendationListItem, type RecommendationStage, type Settings } from "@iuno/contracts";
import { DEFAULT_SETTINGS } from "@iuno/domain/profile";
import { http, HttpResponse, type HttpHandler } from "msw";
import { fixture } from "./fixtures";
import { invalid, problem, readMutation, rejectMissingKey } from "./problems";

const requestedAt = "2026-12-24T03:00:00.000Z";
const jobId = (number: number) => `00000000-0000-4000-8000-0000000009${String(number).padStart(2, "0")}`;

export const makeSettings = (overrides: Partial<Settings> = {}): Settings => fixture(SettingsSchema, { ...DEFAULT_SETTINGS, version: 0, updatedAt: null, ...overrides });

export const makeJob = (overrides: Partial<RecommendationJob> = {}): RecommendationJob => fixture(RecommendationJobSchema, { id: jobId(1), status: "pending", requestedAt, completedAt: null, recommendationId: null, events: [], ...overrides });

/** What can happen to a job, before it gets its place in the order. */
type Happening = RecommendationStage | { [Type in RecommendationJobEvent["type"]]: Omit<Extract<RecommendationJobEvent, { type: Type }>, "sequence" | "at"> }[RecommendationJobEvent["type"]];
const happenedAt = "2026-12-24T03:00:05.000Z";

/** The events of a job in order, from the first one on. */
export const jobEvents = (...happenings: Happening[]): RecommendationJobEvent[] => happenings.map((happening, index) =>
  ({ ...(typeof happening === "string" ? { type: "stage" as const, stage: happening } : happening), sequence: index + 1, at: happenedAt }) as RecommendationJobEvent);

/** The job that these events lead to, as the API would answer. */
export function jobAfter(events: RecommendationJobEvent[], overrides: Partial<RecommendationJob> = {}): RecommendationJob {
  const last = events.at(-1);
  const isOver = last !== undefined && last.type !== "stage" && last.type !== "retrying";
  return makeJob({
    events,
    status: last === undefined || last.type === "retrying" ? "pending" : last.type === "stage" ? "evaluating" : last.type,
    completedAt: isOver ? last.at : null,
    recommendationId: last?.type === "completed" ? last.recommendationId : null,
    ...overrides,
  });
}

export const RECOMMENDATION_ID = "00000000-0000-4000-8000-000000000801";
const factId = "00000000-0000-4000-8000-000000000811";
const claim = (code: string, text: string) => ({ code, text, factIds: [factId] });

/** Nothing to buy, unless a test says otherwise. */
export const makeRecommendation = (overrides: Partial<Recommendation> = {}): Recommendation => fixture(RecommendationSchema, {
  id: RECOMMENDATION_ID, jobId: jobId(1), createdAt: happenedAt, action: "HOLD", summary: "Tidak perlu membeli apa pun sekarang. Simpan uang ini.",
  request: { goal: null, amount: "200000", confirmedFreeCash: "500000", horizonMonths: 40, assetClasses: null, constraints: { instrumentIds: null, excludedInstrumentIds: [], maxRiskLevel: null, committedPurchases: "0" } },
  currency: "IDR", investableCash: "200000", remainingCash: "200000", purchases: [], saving: null,
  reasons: [claim("target_reached", "Porsimu sudah sesuai target.")], risks: [], assumptions: [], alternatives: [], invalidationTriggers: [claim("profile_changed", "Profilmu berubah.")],
  confidence: { level: "high", reasons: [claim("complete", "Tidak ada data yang kurang.")] },
  behavior: [], pausedUntil: null, reviewOn: "2027-03-24", freshUntil: null, pricesFrom: null, candidates: [],
  facts: [{ id: factId, type: "available_cash", value: "200000", unit: "idr", instrumentId: null, subject: null, asOf: requestedAt, receivedAt: requestedAt, formulaVersion: "1", source: null }],
  explanation: { writtenBy: "iuno", reason: "no_consent" },
  versions: { model: null, prompt: null, answer: null, validator: null, policy: "1", formula: "1", schema: "1", snapshot: "1" },
  disclaimer: { version: "1", text: "Bukan nasihat keuangan." },
  ...overrides,
});

/** What the history shows of a recommendation. */
export const listed = ({ id, jobId, createdAt, action, summary, confidence, request, investableCash, remainingCash, pricesFrom, freshUntil }: Recommendation): RecommendationListItem =>
  fixture(RecommendationListItemSchema, { id, jobId, createdAt, action, summary, confidence: confidence.level, goal: request.goal, amount: request.amount, investableCash, remainingCash, pricesFrom, freshUntil });

export const makeDecision = (overrides: Partial<RecommendationDecision> = {}): RecommendationDecision =>
  fixture(RecommendationDecisionSchema, { id: crypto.randomUUID(), decision: "accept", actualAmount: null, reason: null, emotion: null, reviewOn: null, decidedAt: "2026-12-24T04:00:00.000Z", ...overrides });

/** Accepts requests as the API does: the same key is the same request. `state` shows what was accepted. */
export function recommendationHandlers({ settings = makeSettings(), jobs = [], recommendations = [], decisions = [] }: { settings?: Settings; jobs?: RecommendationJob[]; recommendations?: Recommendation[]; decisions?: RecommendationDecision[] } = {}) {
  const state = { settings, jobs: [...jobs], recommendations: [...recommendations], decisions: [...decisions], requests: [] as CreateRecommendationRequest[] };
  const keys = new Map<string, RecommendationJob>();
  const decided = new Map<string, RecommendationDecision>();
  const handlers: HttpHandler[] = [
    http.get("*/v1/settings", () => HttpResponse.json(state.settings)),
    http.post("*/v1/recommendation-requests", async ({ request }) => {
      const input = await readMutation(request, CreateRecommendationRequestSchema);
      if (input instanceof Response) return input;
      const key = request.headers.get("Idempotency-Key")!;
      const job = keys.get(key) ?? makeJob({ id: jobId(state.jobs.length + 1) });
      if (!keys.has(key)) {
        keys.set(key, job);
        state.jobs.push(job);
        state.requests.push(input);
      }
      return HttpResponse.json(job, { status: 202 });
    }),
    http.get("*/v1/recommendation-jobs/:id", ({ request, params }) => {
      const job = state.jobs.find(({ id }) => id === params.id);
      return job ? HttpResponse.json(job) : problem(request, 404, PROBLEM_CODES.resourceNotFound, "Permintaan rekomendasi tidak ditemukan.");
    }),
    http.post("*/v1/recommendation-jobs/:id/cancel", ({ request, params }) => {
      const rejected = rejectMissingKey(request);
      if (rejected) return rejected;
      state.jobs = state.jobs.map((job) => job.id !== params.id || job.completedAt !== null ? job
        : { ...job, status: "cancelled", completedAt: happenedAt, events: [...job.events, { type: "cancelled", sequence: job.events.length + 1, at: happenedAt }] });
      return HttpResponse.json(state.jobs.find(({ id }) => id === params.id));
    }),
    http.post("*/v1/recommendation-jobs/:id/retry", ({ request }) => {
      const rejected = rejectMissingKey(request);
      if (rejected) return rejected;
      const key = request.headers.get("Idempotency-Key")!;
      const job = keys.get(key) ?? makeJob({ id: jobId(state.jobs.length + 1) });
      if (!keys.has(key)) state.jobs.push(job);
      keys.set(key, job);
      return HttpResponse.json(job, { status: 202 });
    }),
    // Newest first, as they are given; the cursor is the place of the next one.
    http.get("*/v1/recommendations", ({ request }) => {
      const query = new URL(request.url).searchParams;
      const matching = state.recommendations.filter(({ action }) => query.get("action") === null || action === query.get("action"));
      const [start, limit] = [Number(query.get("cursor") ?? 0), Number(query.get("limit") ?? 20)];
      const hasNextPage = matching.length > start + limit;
      return HttpResponse.json(fixture(RecommendationPageSchema, { items: matching.slice(start, start + limit).map(listed), pageInfo: { hasNextPage, nextCursor: hasNextPage ? String(start + limit) : null } }));
    }),
    http.get("*/v1/recommendations/:id", ({ request, params }) => {
      const found = state.recommendations.find(({ id }) => id === params.id);
      return found ? HttpResponse.json(found) : problem(request, 404, PROBLEM_CODES.resourceNotFound, "Rekomendasi tidak ditemukan.");
    }),
    // Those of the one recommendation a test shows.
    http.get("*/v1/recommendations/:id/decisions", () => HttpResponse.json(fixture(RecommendationDecisionListSchema, { items: state.decisions }))),
    http.post("*/v1/recommendations/:id/decision", async ({ request, params }) => {
      const input = await readMutation(request, RecordDecisionSchema);
      if (input instanceof Response) return input;
      const pausedUntil = state.recommendations.find(({ id }) => id === params.id)?.pausedUntil ?? null;
      if (input.decision === "accept" && input.reason === null && pausedUntil !== null && new Date(pausedUntil) > new Date()) {
        return invalid(request, [{ path: ["body", "reason"], code: "custom", message: "Rekomendasi ini masih dalam jeda pertimbangan. Tulis alasanmu untuk menerimanya sekarang." }]);
      }
      const key = request.headers.get("Idempotency-Key")!;
      const decision = decided.get(key) ?? makeDecision({ ...input, decidedAt: new Date().toISOString() });
      if (!decided.has(key)) state.decisions.unshift(decision);
      decided.set(key, decision);
      return HttpResponse.json(decision, { status: 201 });
    }),
  ];
  return { state, handlers };
}
