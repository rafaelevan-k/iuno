import { DataHealthSchema, PriceRefreshSchema, PROBLEM_CODES, RetriedJobSchema, SystemHealthSchema, type DataHealth, type FailedJob, type SystemHealth } from "@iuno/contracts";
import { http, HttpResponse } from "msw";
import { fixture } from "./fixtures";
import { problem, rejectMissingKey } from "./problems";

const at = "2026-12-27T03:00:00.000Z";

export const makeProvider = (overrides: Partial<DataHealth["providers"][number]> = {}): DataHealth["providers"][number] => ({
  name: "EODHD", status: "working", lastSuccessAt: at, lastFailureAt: null, lastFailure: null, pausedUntil: null, lastWeek: { used: 40, held: 0, failed: 0 }, quota: { limit: 20, used: 5 }, ...overrides,
});

export const HEALTHY_DATA: DataHealth = {
  checkedAt: at, providers: [makeProvider()],
  prices: { trackedCount: 3, validCount: 3, staleCount: 0, missingCount: 0, heldCount: 0, sources: [{ name: "Situs manajer investasi", instrumentCount: 3, staleCount: 0, oldestDate: "2026-12-20", latestDate: "2026-12-26" }] },
  indicators: [
    { indicator: "bi_rate", status: "valid", date: "2026-12-18", source: "Bank Indonesia" }, { indicator: "inflation_yoy", status: "valid", date: "2026-11-30", source: "BPS" },
    { indicator: "time_deposit_rate", status: "missing", date: null, source: null }, { indicator: "deposit_guarantee_rate", status: "missing", date: null, source: null },
  ],
  refresh: { status: "available", availableAt: null, lastFinishedAt: "2026-12-26T16:00:00.000Z" },
};

export const HEALTHY_SYSTEM: SystemHealth = {
  checkedAt: at, degraded: [],
  jobs: { lastScheduledAt: at, waiting: 0, running: 0, retrying: 0, overdue: 0, failedCount: 0, failed: [] },
  sync: { conflictCount: 0, oldestConflictAt: null, rejected: [] },
  ai: { month: "2026-12", obstacle: null, model: { provider: { id: "openai", name: "OpenAI" }, id: "contoh-1", name: "Contoh 1" }, budget: { limit: "75000", used: "15000", uncertain: "0", remaining: "60000" }, failures: [] },
};

export const makeFailedJob = (overrides: Partial<FailedJob> = {}): FailedJob => {
  const id = overrides.id ?? crypto.randomUUID();
  return { id, type: "check_alerts", errorCode: "UNEXPECTED", traceId: `job:${id}`, attempts: 5, failedAt: at, recoveredAt: null, retry: "available", retryAvailableAt: null, ...overrides };
};
/** As the API counts them. */
export const withFailedJobs = (...failed: FailedJob[]): SystemHealth => ({ ...HEALTHY_SYSTEM, jobs: { ...HEALTHY_SYSTEM.jobs, failedCount: failed.length, failed } });

/** What the health page asks for. A test changes `state` to let something happen, and leaves `data` or `system` undefined for a check that fails. */
export function healthHandlers({ data = HEALTHY_DATA, system = HEALTHY_SYSTEM }: { data?: DataHealth; system?: SystemHealth } = {}) {
  const state = { data: data as DataHealth | undefined, system: system as SystemHealth | undefined, refreshes: 0, retried: [] as string[] };
  const failed = (request: Request) => problem(request, 500, PROBLEM_CODES.internalServerError, "The API could not complete the request.");
  const handlers = [
    http.get("*/v1/data-health", ({ request }) => state.data ? HttpResponse.json(fixture(DataHealthSchema, state.data)) : failed(request)),
    http.get("*/v1/system-health", ({ request }) => state.system ? HttpResponse.json(fixture(SystemHealthSchema, state.system)) : failed(request)),
    http.post("*/v1/data-health/refresh", ({ request }) => {
      const refusal = rejectMissingKey(request);
      if (refusal) return refusal;
      state.refreshes += 1;
      const refresh = fixture(PriceRefreshSchema, { status: "running", availableAt: null, lastFinishedAt: state.data!.refresh.lastFinishedAt });
      state.data = { ...state.data!, refresh };
      return HttpResponse.json(refresh, { status: 202 });
    }),
    http.post("*/v1/system-health/jobs/:id/retry", ({ request, params }) => {
      const refusal = rejectMissingKey(request);
      if (refusal) return refusal;
      const { jobs } = state.system!;
      const job = jobs.failed.find(({ id }) => id === params.id);
      if (!job) return problem(request, 409, PROBLEM_CODES.jobConflict, "Pekerjaan ini tidak sedang gagal, jadi tidak perlu dicoba lagi.");
      state.retried.push(job.id);
      state.system = { ...state.system!, jobs: { ...jobs, running: jobs.running + 1, failedCount: jobs.failedCount - 1, failed: jobs.failed.filter(({ id }) => id !== job.id) } };
      return HttpResponse.json(fixture(RetriedJobSchema, { id: job.id, type: job.type, traceId: job.traceId }), { status: 202 });
    }),
  ];
  return { state, handlers };
}
