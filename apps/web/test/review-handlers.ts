import {
  CompleteOutcomeReviewSchema,
  DecisionQualitySchema,
  OutcomeReviewItemSchema,
  OutcomeReviewPageSchema,
  OutcomeReviewQuerySchema,
  OutcomeReviewReceiptSchema,
  OutcomeReviewSchema,
  PostponeOutcomeReviewSchema,
  PROBLEM_CODES,
  type DecisionQuality,
  type OutcomeReview,
  type ProcessCheck,
} from "@iuno/contracts";
import { http, HttpResponse, type HttpHandler } from "msw";
import { todayInJakarta } from "@/lib/format";
import { shiftDate } from "./dates";
import { fixture, moneyMarketFund } from "./fixtures";
import { invalid, problem, readMutation } from "./problems";

const { id, assetClass, symbol, name } = moneyMarketFund;
export const REVIEWED_FUND = { id, assetClass, symbol, name };
const completedAt = "2026-12-24T04:00:00.000Z";

const PROCESS: ProcessCheck[] = [
  { check: "budget", result: "met", text: "Uang baru di November 2026 Rp200.000, sedangkan budgetmu waktu itu Rp200.000." },
  { check: "risk", result: "met", text: "Tingkat risikonya 1, dan batasmu waktu itu 3." },
  { check: "thesis", result: "not_met", text: "Alasannya baru tercatat 28 hari setelah transaksinya." },
  { check: "pause", result: "not_applicable", text: "Tidak ada jeda pertimbangan untuk keputusan ini." },
  { check: "triggers", result: "unknown", text: "Jawab saat mengisi tinjauan." },
];

/** Open and due, unless said otherwise. */
export const makeReview = (overrides: Partial<OutcomeReview> = {}): OutcomeReview => {
  const dueOn = overrides.dueOn ?? shiftDate(0);
  return fixture(OutcomeReviewSchema, {
    id: crypto.randomUUID(), version: 1, source: { type: "journal_entry", journalEntryId: crypto.randomUUID(), writtenOn: "2026-11-24" }, status: "open", dueOn, isDue: overrides.status !== "completed" && dueOn <= todayInJakarta(),
    completedAt: null, reasoning: "Dana kas cocok untuk dana darurat.", instrument: REVIEWED_FUND, recommendation: null, score: null, process: PROCESS,
    outcomes: [{
      transactionId: crypto.randomUUID(), side: "buy", instrument: REVIEWED_FUND, from: "2026-11-20", to: "2026-12-23", returnPercent: "-2.5", benchmark: { name: "Indeks pasar uang", returnPercent: "0.4" }, isShortPeriod: true,
      context: "Perubahan harga sejak pembelian, belum termasuk pendapatan, biaya, dan pajak.",
    }],
    answers: null, ...overrides,
  });
};

export const completedReview = (overrides: Partial<OutcomeReview> = {}): OutcomeReview => makeReview({
  version: 2, status: "completed", completedAt, score: { met: 3, assessed: 4, percent: 75, level: "medium" },
  answers: { thesisStatus: "changed", triggersChecked: true, lesson: "Catat alasannya di hari yang sama.", hasLesson: true }, ...overrides,
});

/** Answers as the API does. `quality` replaces what is counted from the reviews; `change` replaces a review from somewhere else. */
export function reviewHandlers(initial: OutcomeReview[] = [], quality: Partial<DecisionQuality> = {}) {
  const state = { reviews: [...initial] };
  const change = (changed: OutcomeReview) => { state.reviews = state.reviews.map((review) => review.id === changed.id ? changed : review); };
  const open = () => state.reviews.filter(({ status }) => status === "open").sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const completed = () => state.reviews.filter(({ status }) => status === "completed").sort((a, b) => b.completedAt!.localeCompare(a.completedAt!));
  const receipt = (review: OutcomeReview) => HttpResponse.json(OutcomeReviewReceiptSchema.strip().parse(review));
  function find(request: Request, wanted: unknown): OutcomeReview | Response {
    return state.reviews.find((candidate) => candidate.id === wanted) ?? problem(request, 404, PROBLEM_CODES.resourceNotFound, "Tinjauan ini tidak ditemukan.");
  }
  function current(request: Request, wanted: unknown): OutcomeReview | Response {
    const review = find(request, wanted);
    return review instanceof Response || request.headers.get("If-Match") === `"${review.version}"` ? review : problem(request, 412, PROBLEM_CODES.preconditionFailed, "Data ini sudah diubah dari tempat lain.");
  }

  const handlers: HttpHandler[] = [
    http.get("*/v1/outcome-reviews", ({ request }) => {
      const { status, cursor, limit } = OutcomeReviewQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
      const matching = status === "completed" ? completed() : open().filter(({ isDue }) => status === "open" || isDue);
      const start = Number(cursor ?? 0);
      const hasNextPage = matching.length > start + limit;
      return HttpResponse.json(fixture(OutcomeReviewPageSchema, { items: matching.slice(start, start + limit).map((review) => OutcomeReviewItemSchema.strip().parse(review)), pageInfo: { hasNextPage, nextCursor: hasNextPage ? String(start + limit) : null } }));
    }),
    http.get("*/v1/outcome-reviews/summary", () => {
      const theses = completed().map(({ answers }) => answers!.thesisStatus);
      const count = (status: string) => theses.filter((candidate) => candidate === status).length;
      return HttpResponse.json(fixture(DecisionQualitySchema, {
        open: open().length, due: open().filter(({ isDue }) => isDue).length, nextDueOn: open()[0]?.dueOn ?? null, since: shiftDate(-365),
        completed: completed().length, scored: completed().filter(({ score }) => score !== null).length, minimumScored: 3, score: null,
        checks: (["budget", "risk", "thesis", "pause", "triggers"] as const).map((check) => ({ check, met: 0, assessed: 0 })),
        theses: { holds: count("holds"), changed: count("changed"), broken: count("broken") }, ...quality,
      }));
    }),
    http.get("*/v1/outcome-reviews/:id", ({ request, params }) => {
      const review = find(request, params.id);
      return review instanceof Response ? review : HttpResponse.json(review);
    }),
    http.put("*/v1/outcome-reviews/:id/completion", async ({ request, params }) => {
      const input = await readMutation(request, CompleteOutcomeReviewSchema);
      if (input instanceof Response) return input;
      const review = current(request, params.id);
      if (review instanceof Response) return review;
      if (input.nextReviewOn !== null && review.status === "completed") return invalid(request, [{ path: ["body", "nextReviewOn"], code: "custom", message: "Tinjauan ini sudah selesai." }]);
      const process = review.process.map((check): ProcessCheck => check.check === "triggers" ? { ...check, result: input.triggersChecked ? "met" : "not_met", text: "Menurut jawabanmu." } : check);
      const met = process.filter(({ result }) => result === "met").length;
      const assessed = met + process.filter(({ result }) => result === "not_met").length;
      const { nextReviewOn, ...answers } = input;
      const saved = completedReview({ ...review, version: review.version + 1, status: "completed", isDue: false, completedAt, process, score: { met, assessed, percent: Math.round(100 * met / assessed), level: "medium" }, answers: { ...answers, hasLesson: answers.lesson !== null } });
      change(saved);
      if (nextReviewOn !== null) state.reviews.push(makeReview({ ...review, id: crypto.randomUUID(), version: 1, dueOn: nextReviewOn, isDue: false }));
      return receipt(saved);
    }),
    http.put("*/v1/outcome-reviews/:id/due-date", async ({ request, params }) => {
      const input = await readMutation(request, PostponeOutcomeReviewSchema);
      if (input instanceof Response) return input;
      const review = current(request, params.id);
      if (review instanceof Response) return review;
      if (review.status === "completed") return problem(request, 409, PROBLEM_CODES.reviewConflict, "Tinjauan ini sudah selesai, jadi tanggalnya tidak bisa dipindah lagi.");
      if (input.dueOn <= todayInJakarta()) return invalid(request, [{ path: ["body", "dueOn"], code: "custom", message: "Pilih tanggal setelah hari ini." }]);
      const saved = { ...review, version: review.version + 1, dueOn: input.dueOn, isDue: false };
      change(saved);
      return receipt(saved);
    }),
  ];
  return { state, handlers, change };
}
