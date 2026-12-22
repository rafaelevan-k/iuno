import { CreateGoalSchema, GoalPageSchema, GoalSchema, PROBLEM_CODES, ReplaceGoalSchema, type AssetClass, type CreateGoal, type Goal } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { addMonths, findAllocationMismatches, requiredMonthlyContribution, wholeMonthsUntil } from "@iuno/domain/goals";
import { http, HttpResponse, type HttpHandler } from "msw";
import { todayInJakarta } from "@/lib/format";
import { fixture } from "./fixtures";
import { invalid, problem, readMutation } from "./problems";

/** A date for a goal; the plan depends on how far away it is. */
export const inMonths = (months: number) => addMonths(todayInJakarta(), months);

const savedAt = "2026-12-21T20:00:00.000Z";
const goalId = (number: number) => `00000000-0000-4000-8000-0000000001${String(number).padStart(2, "0")}`;

/** As the API answers for a goal without transactions. Its progress is calculated and tested there. */
export function makeGoal(input: Partial<CreateGoal> = {}, overrides: Partial<Goal> = {}, maxInstrumentRiskLevel = 7): Goal {
  const fields = CreateGoalSchema.parse({ name: "Dana pendidikan", targetAmount: "12000000", targetDate: inMonths(12), priority: 1, targetAllocation: { money_market_fund: "100" }, ...input });
  const today = todayInJakarta();
  const overdue = fields.targetDate < today;
  const monthsRemaining = wholeMonthsUntil(today, fields.targetDate);
  const mismatches = findAllocationMismatches({ assetClasses: Object.keys(fields.targetAllocation) as AssetClass[], monthsRemaining, maxInstrumentRiskLevel });
  return fixture(GoalSchema, {
    ...fields,
    id: goalId(1),
    version: 1,
    status: "active",
    currency: "IDR",
    progress: { fundedAmount: "0", remainingAmount: fields.targetAmount, percent: "0", reached: false },
    plan: {
      monthsRemaining,
      overdue,
      requiredMonthlyContribution: overdue ? null : formatDecimal(requiredMonthlyContribution({ fundedMinor: BigInt(0), targetMinor: parseDecimal(fields.targetAmount, 2), months: monthsRemaining }), 2),
      assumptions: { annualReturnPercent: "0" },
    },
    warnings: mismatches.map(({ code, assetClass }) => ({ code, assetClass, message: `${code} ${assetClass}` })),
    createdAt: savedAt,
    updatedAt: savedAt,
    archivedAt: null,
    ...overrides,
  });
}

/** The goals as the API keeps them. `riskLevel` is the limit that its warnings use. */
export function goalHandlers(initial: Goal[] = [], riskLevel: () => number = () => 7) {
  const state = {
    goals: [...initial],
    /** Every change that was accepted, in order. */
    saved: [] as object[],
  };
  const shown = () => state.goals.filter(({ status }) => status !== "archived").sort((a, b) => a.priority - b.priority || a.targetDate.localeCompare(b.targetDate));
  const handlers: HttpHandler[] = [
    http.get("*/v1/goals", ({ request }) => {
      const { searchParams } = new URL(request.url);
      const start = Number(searchParams.get("cursor") ?? 0);
      const end = start + Number(searchParams.get("limit") ?? 20);
      const hasNextPage = end < shown().length;
      return HttpResponse.json(fixture(GoalPageSchema, { items: shown().slice(start, end), pageInfo: { hasNextPage, nextCursor: hasNextPage ? String(end) : null } }));
    }),
    http.post("*/v1/goals", async ({ request }) => {
      const input = await readMutation(request, CreateGoalSchema);
      if (input instanceof Response) return input;
      if (input.targetDate <= todayInJakarta()) return invalid(request, [{ path: ["body", "targetDate"], code: "custom", message: "Tanggal target harus setelah hari ini." }]);
      const created = makeGoal(input, { id: goalId(state.goals.length + 1) }, riskLevel());
      state.saved.push(input);
      state.goals.push(created);
      return HttpResponse.json(created, { status: 201 });
    }),
    http.put("*/v1/goals/:id", async ({ request, params }) => {
      const input = await readMutation(request, ReplaceGoalSchema);
      if (input instanceof Response) return input;
      const existing = state.goals.find(({ id }) => id === params.id);
      if (!existing) return problem(request, 404, PROBLEM_CODES.resourceNotFound, "Tujuan ini tidak ditemukan.");
      if (request.headers.get("If-Match") !== `"${existing.version}"`) return problem(request, 412, PROBLEM_CODES.preconditionFailed, "Data ini sudah diubah dari tempat lain.");
      const { status, ...fields } = input;
      const replaced = makeGoal(fields, { id: existing.id, version: existing.version + 1, status }, riskLevel());
      state.saved.push(input);
      state.goals = state.goals.map((goal) => goal.id === existing.id ? replaced : goal);
      return HttpResponse.json(replaced);
    }),
  ];
  return { state, handlers };
}
