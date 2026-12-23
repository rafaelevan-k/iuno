import { CreateRecommendationRequestSchema, PROBLEM_CODES, RecommendationJobSchema, SettingsSchema, type CreateRecommendationRequest, type RecommendationJob, type Settings } from "@iuno/contracts";
import { DEFAULT_SETTINGS } from "@iuno/domain/profile";
import { http, HttpResponse, type HttpHandler } from "msw";
import { fixture } from "./fixtures";
import { problem, readMutation } from "./problems";

const requestedAt = "2026-12-24T03:00:00.000Z";
const jobId = (number: number) => `00000000-0000-4000-8000-0000000009${String(number).padStart(2, "0")}`;

export const makeSettings = (overrides: Partial<Settings> = {}): Settings => fixture(SettingsSchema, { ...DEFAULT_SETTINGS, version: 0, updatedAt: null, ...overrides });

export const makeJob = (overrides: Partial<RecommendationJob> = {}): RecommendationJob => fixture(RecommendationJobSchema, { id: jobId(1), status: "pending", requestedAt, completedAt: null, recommendationId: null, events: [], ...overrides });

/** Accepts requests as the API does: the same key is the same request. `state` shows what was accepted. */
export function recommendationHandlers({ settings = makeSettings(), jobs = [] }: { settings?: Settings; jobs?: RecommendationJob[] } = {}) {
  const state = { settings, jobs: [...jobs], requests: [] as CreateRecommendationRequest[] };
  const keys = new Map<string, RecommendationJob>();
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
  ];
  return { state, handlers };
}
