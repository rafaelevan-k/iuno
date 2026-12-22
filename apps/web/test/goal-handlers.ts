import { CreateGoalSchema, GoalPageSchema, GoalProjectionRequestSchema, GoalProjectionSchema, GoalSchema, PROBLEM_CODES, ReplaceGoalSchema, type AssetClass, type CreateGoal, type Goal } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { addMonths, findAllocationMismatches, goalProgressBps, monthsToTarget, projectedGoalAmount, requiredMonthlyContribution, wholeMonthsUntil } from "@iuno/domain/goals";
import { http, HttpResponse, type HttpHandler } from "msw";
import { todayInJakarta } from "@/lib/format";
import { fixture } from "./fixtures";
import { invalid, problem, readMutation, rejectMissingKey } from "./problems";

/** A date for a goal; the plan depends on how far away it is. */
export const inMonths = (months: number) => addMonths(todayInJakarta(), months);

const savedAt = "2026-12-21T20:00:00.000Z";
const goalId = (number: number) => `00000000-0000-4000-8000-0000000001${String(number).padStart(2, "0")}`;

const toMinor = (amount: string) => parseDecimal(amount, 2);
const fromMinor = (minor: bigint) => formatDecimal(minor, 2);

function findWarnings(targetAllocation: Goal["targetAllocation"], monthsRemaining: number, maxInstrumentRiskLevel: number) {
  const assetClasses = Object.keys(targetAllocation) as AssetClass[];
  return findAllocationMismatches({ assetClasses, monthsRemaining, maxInstrumentRiskLevel }).map(({ code, assetClass }) => ({ code, assetClass, message: `${code} ${assetClass}` }));
}

/** As the API answers. What is funded comes from the ledger, so a test has to say it. */
export function makeGoal(input: Partial<CreateGoal> = {}, { fundedAmount = "0", ...overrides }: Partial<Goal> & { fundedAmount?: string } = {}, maxInstrumentRiskLevel = 7): Goal {
  const fields = CreateGoalSchema.parse({ name: "Dana pendidikan", targetAmount: "12000000", targetDate: inMonths(12), priority: 1, targetAllocation: { money_market_fund: "100" }, ...input });
  const today = todayInJakarta();
  const [fundedMinor, targetMinor] = [toMinor(fundedAmount), toMinor(fields.targetAmount)];
  const reached = fundedMinor >= targetMinor;
  const overdue = !reached && fields.targetDate < today;
  const monthsRemaining = wholeMonthsUntil(today, fields.targetDate);
  const isOpen = overrides.status !== "completed" && overrides.status !== "archived";
  return fixture(GoalSchema, {
    ...fields,
    id: goalId(1),
    version: 1,
    status: "active",
    currency: "IDR",
    progress: { fundedAmount, remainingAmount: reached ? "0" : fromMinor(targetMinor - fundedMinor), percent: formatDecimal(goalProgressBps(fundedMinor, targetMinor), 2), reached },
    plan: {
      monthsRemaining,
      overdue,
      requiredMonthlyContribution: overdue ? null : fromMinor(requiredMonthlyContribution({ fundedMinor, targetMinor, months: monthsRemaining })),
      assumptions: { annualReturnPercent: "0" },
    },
    warnings: isOpen && !overdue ? findWarnings(fields.targetAllocation, monthsRemaining, maxInstrumentRiskLevel) : [],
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
    /** Every simulation that was asked for, in order. */
    projected: [] as object[],
  };
  const listed = (status: string | null) => state.goals.filter((goal) => status === null ? goal.status !== "archived" : goal.status === status).sort((a, b) => a.priority - b.priority || a.targetDate.localeCompare(b.targetDate));
  /** The goal to change, or the API's answer when it is missing or outdated. */
  function current(request: Request, id: unknown): Goal | Response {
    const goal = state.goals.find((item) => item.id === id);
    if (!goal) return problem(request, 404, PROBLEM_CODES.resourceNotFound, "Tujuan ini tidak ditemukan.");
    if (request.headers.get("If-Match") !== `"${goal.version}"`) return problem(request, 412, PROBLEM_CODES.preconditionFailed, "Data ini sudah diubah dari tempat lain.");
    return goal;
  }

  const handlers: HttpHandler[] = [
    http.get("*/v1/goals", ({ request }) => {
      const { searchParams } = new URL(request.url);
      const start = Number(searchParams.get("cursor") ?? 0);
      const end = start + Number(searchParams.get("limit") ?? 20);
      const goals = listed(searchParams.get("status"));
      const hasNextPage = end < goals.length;
      return HttpResponse.json(fixture(GoalPageSchema, { items: goals.slice(start, end), pageInfo: { hasNextPage, nextCursor: hasNextPage ? String(end) : null } }));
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
      const existing = current(request, params.id);
      if (existing instanceof Response) return existing;
      const { status, ...fields } = input;
      const replaced = makeGoal(fields, { id: existing.id, version: existing.version + 1, status, fundedAmount: existing.progress.fundedAmount }, riskLevel());
      state.saved.push(input);
      state.goals = state.goals.map((goal) => goal.id === existing.id ? replaced : goal);
      return HttpResponse.json(replaced);
    }),
    http.delete("*/v1/goals/:id", ({ request, params }) => {
      const existing = rejectMissingKey(request) ?? current(request, params.id);
      if (existing instanceof Response) return existing;
      state.goals = state.goals.map((goal) => goal.id === existing.id ? { ...goal, version: goal.version + 1, status: "archived", archivedAt: savedAt } : goal);
      return new HttpResponse(null, { status: 204 });
    }),
    // The same steps as the API, with the same calculations.
    http.post("*/v1/goals/:id/projection", async ({ request, params }) => {
      const input = GoalProjectionRequestSchema.parse(await request.json());
      const goal = state.goals.find(({ id }) => id === params.id);
      if (!goal) return problem(request, 404, PROBLEM_CODES.resourceNotFound, "Tujuan ini tidak ditemukan.");
      const [today, targetDate] = [todayInJakarta(), input.targetDate ?? goal.targetDate];
      if (targetDate < today) return invalid(request, [{ path: ["body", "targetDate"], code: "custom", message: "Tanggal target sudah lewat. Pilih tanggal baru untuk simulasi." }]);
      state.projected.push(input);
      const months = wholeMonthsUntil(today, targetDate);
      const plan = { fundedMinor: toMinor(goal.progress.fundedAmount), targetMinor: toMinor(goal.targetAmount), months, annualReturnBps: parseDecimal(input.annualReturnPercent, 2) };
      const required = requiredMonthlyContribution(plan);
      const scenario = { ...plan, contributionMinor: input.monthlyContribution === undefined ? required : toMinor(input.monthlyContribution) };
      const shortfall = plan.targetMinor - projectedGoalAmount(scenario);
      const completion = monthsToTarget(scenario);
      return HttpResponse.json(fixture(GoalProjectionSchema, {
        targetDate,
        monthsRemaining: months,
        monthlyContribution: fromMinor(scenario.contributionMinor),
        assumptions: { annualReturnPercent: input.annualReturnPercent },
        targetAmount: goal.targetAmount,
        fundedAmount: goal.progress.fundedAmount,
        requiredMonthlyContribution: fromMinor(required),
        projectedAmount: fromMinor(plan.targetMinor - shortfall),
        shortfallAmount: shortfall > BigInt(0) ? fromMinor(shortfall) : "0",
        reachesTarget: shortfall <= BigInt(0),
        estimatedCompletionDate: completion === null ? null : addMonths(today, completion),
        warnings: findWarnings(goal.targetAllocation, months, riskLevel()),
      }));
    }),
  ];
  return { state, handlers };
}
