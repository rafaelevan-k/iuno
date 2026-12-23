import {
  AssetClassSchema,
  PROBLEM_CODES,
  type AssetClass,
  type CreateGoal,
  type CursorPage,
  type Goal,
  type GoalListQuery,
  type GoalProjection,
  type GoalProjectionRequest,
  type GoalWarning,
  type ReplaceGoal,
} from "@iuno/contracts";
import type { GoalPosition, GoalRecord, GoalRepository, GoalRow, GoalTransactionRow, RiskAssessmentRepository } from "@iuno/db";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import {
  addMonths,
  calculateGoalFunding,
  findAllocationMismatches,
  goalProgressBps,
  MAX_PROJECTION_MONTHS,
  monthsToTarget,
  projectedGoalAmount,
  requiredMonthlyContribution,
  wholeMonthsUntil,
  type GoalTransaction,
} from "@iuno/domain/goals";
import { MONEY_FRACTION_DIGITS, type UnitAction } from "@iuno/domain/portfolio";

import { decodeCursor, encodeCursor } from "../http/cursor.js";
import { ApiError } from "../http/errors.js";
import { assertIfMatch } from "../http/etag.js";
import type { MutationContext } from "../http/idempotency.js";
import { toUnitActions } from "../instruments/corporate-actions.js";
import { jakartaDateOf } from "../jakarta-time.js";

const PERCENT_FRACTION_DIGITS = 2;
const QUANTITY_FRACTION_DIGITS = 6;

const toMinor = (amount: string) => parseDecimal(amount, MONEY_FRACTION_DIGITS);
const fromMinor = (amount: bigint) => formatDecimal(amount, MONEY_FRACTION_DIGITS);

const ASSET_CLASS_LABELS: Record<AssetClass, string> = {
  cash: "Kas",
  money_market_fund: "Reksa dana pasar uang",
  bond_fund: "Reksa dana obligasi",
  equity_fund: "Reksa dana saham",
  government_bond: "Obligasi negara",
  corporate_bond: "Obligasi korporasi",
  equity: "Saham",
};

/** Target dates are calendar dates in the user's country, not in UTC. */
export const todayInJakarta = (now = new Date()) => jakartaDateOf(now);

function invalidField(field: string, message: string): ApiError {
  return new ApiError(PROBLEM_CODES.validationError, message, [{ path: ["body", field], code: "custom", message }]);
}

function assertFutureDate(targetDate: string, today: string) {
  if (targetDate <= today) {
    throw invalidField("targetDate", "Tanggal target harus setelah hari ini.");
  }
  if (targetDate > addMonths(today, MAX_PROJECTION_MONTHS)) {
    throw invalidField("targetDate", "Tanggal target paling lama 100 tahun dari sekarang.");
  }
}

function toRecord(input: CreateGoal, status: GoalRecord["status"]): GoalRecord {
  if (toMinor(input.liquidityNeed) > toMinor(input.targetAmount)) {
    throw invalidField("liquidityNeed", "Kebutuhan likuiditas tidak boleh melebihi target.");
  }
  return {
    name: input.name,
    targetAmount: input.targetAmount,
    targetDate: input.targetDate,
    priority: input.priority,
    liquidityNeed: input.liquidityNeed,
    targetAllocation: Object.fromEntries(
      Object.entries(input.targetAllocation)
        .map(([assetClass, share]) => [assetClass, parseDecimal(share, PERCENT_FRACTION_DIGITS)] as const)
        .filter(([, share]) => share > 0n)
        .map(([assetClass, share]) => [assetClass, formatDecimal(share, PERCENT_FRACTION_DIGITS)]),
    ),
    status,
  };
}

export function toGoalTransaction(row: GoalTransactionRow): GoalTransaction {
  const side = row.type === "buy" || row.type === "subscription" ? "buy" as const
    : row.type === "sell" || row.type === "redemption" ? "sell" as const
      : undefined;
  return {
    id: row.id,
    cashMinor: toMinor(row.cashAmount),
    occurredAt: row.occurredAt.toISOString(),
    units: side === undefined || row.instrumentId === null || row.quantity === null ? undefined : {
      instrumentId: row.instrumentId,
      side,
      quantityMicros: parseDecimal(row.quantity, QUANTITY_FRACTION_DIGITS),
      grossMinor: toMinor(row.grossAmount),
      feeMinor: toMinor(row.feeAmount),
      taxMinor: toMinor(row.taxAmount),
    },
  };
}

const cursorOf = ({ priority, targetDate, id }: GoalRow) => encodeCursor([String(priority), targetDate, id]);

function readCursor(cursor: string): GoalPosition {
  const [priority = "", targetDate = "", id = "", ...rest] = decodeCursor(cursor);
  if (
    rest.length > 0 || !/^[1-5]$/.test(priority) || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)
    || Number.isNaN(Date.parse(targetDate)) || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)
  ) {
    throw new ApiError(PROBLEM_CODES.invalidCursor);
  }
  return { priority: Number(priority), targetDate, id };
}

/** What applies to every goal in one response. */
type Situation = { today: string; maxInstrumentRiskLevel: number | undefined };

function findWarnings(goal: GoalRow, monthsRemaining: number, { maxInstrumentRiskLevel }: Situation): GoalWarning[] {
  const assetClasses = AssetClassSchema.options.filter((assetClass) => goal.targetAllocation[assetClass] !== undefined);
  const warnings = findAllocationMismatches({ assetClasses, monthsRemaining, maxInstrumentRiskLevel })
    .map((mismatch): GoalWarning => {
      const label = ASSET_CLASS_LABELS[mismatch.assetClass];
      return {
        code: mismatch.code,
        assetClass: mismatch.assetClass,
        message: mismatch.code === "HORIZON_TOO_SHORT"
          ? `${label} umumnya untuk jangka waktu minimal ${mismatch.minimumMonths} bulan, sedangkan sisa waktu tujuan ini ${monthsRemaining} bulan.`
          : `Tingkat risiko ${label.toLowerCase()} umumnya ${mismatch.riskLevel} dari 7, di atas batas profil risikomu.`,
      };
    });
  if (maxInstrumentRiskLevel === undefined) {
    warnings.push({
      code: "RISK_NOT_ASSESSED",
      assetClass: null,
      message: "Profil risiko belum diisi, jadi kecocokan risikonya belum bisa diperiksa.",
    });
  }
  return warnings;
}

export class GoalService {
  constructor(
    private readonly goals: GoalRepository,
    private readonly riskAssessments: RiskAssessmentRepository,
  ) {}

  async list({ status, cursor, limit }: GoalListQuery): Promise<CursorPage<Goal>> {
    const rows = await this.goals.list({
      status,
      after: cursor === undefined ? undefined : readCursor(cursor),
      // One more than asked for tells whether another page follows.
      limit: limit + 1,
    });
    const shown = rows.slice(0, limit);
    const last = rows.length > limit ? shown.at(-1) : undefined;
    return {
      items: await this.toGoals(shown),
      pageInfo: { nextCursor: last === undefined ? null : cursorOf(last), hasNextPage: last !== undefined },
    };
  }

  async get(id: string): Promise<Goal> {
    return this.toGoal(await this.find(this.goals, id));
  }

  async create(input: CreateGoal, context: MutationContext): Promise<Goal> {
    assertFutureDate(input.targetDate, todayInJakarta());
    return this.toGoal(await this.goals.withGoalTransaction(context, (goals) => goals.create(toRecord(input, "active"))));
  }

  async replace(id: string, input: ReplaceGoal, context: MutationContext): Promise<Goal> {
    const updated = await this.goals.withGoalTransaction(context, async (goals) => {
      const existing = await this.find(goals, id);
      assertIfMatch(context.ifMatch, existing);
      // A goal whose date has passed can still be renamed or completed.
      if (input.targetDate !== existing.targetDate) assertFutureDate(input.targetDate, todayInJakarta());
      return goals.replace(id, toRecord(input, input.status));
    });
    if (updated === undefined) throw new Error("The goal was not returned");
    return this.toGoal(updated);
  }

  async archive(id: string, context: MutationContext): Promise<void> {
    await this.goals.withGoalTransaction(context, async (goals) => {
      const existing = await this.find(goals, id);
      if (existing.status === "archived") return;
      assertIfMatch(context.ifMatch, existing);
      await goals.archive(id);
    });
  }

  /** Calculates another plan for the goal without storing anything. */
  async project(id: string, input: GoalProjectionRequest): Promise<GoalProjection> {
    const goal = await this.find(this.goals, id);
    const situation = await this.readSituation();
    const { today } = situation;
    const targetDate = input.targetDate ?? goal.targetDate;
    if (input.targetDate !== undefined) assertFutureDate(targetDate, today);
    else if (targetDate < today) {
      throw invalidField("targetDate", "Tanggal target sudah lewat. Pilih tanggal baru untuk simulasi.");
    }

    const plan = {
      fundedMinor: calculateGoalFunding((await this.goals.listLinkedTransactions([id])).map(toGoalTransaction), toUnitActions(await this.goals.listCorporateActions())),
      targetMinor: toMinor(goal.targetAmount),
      months: wholeMonthsUntil(today, targetDate),
      annualReturnBps: parseDecimal(input.annualReturnPercent, PERCENT_FRACTION_DIGITS),
    };
    const required = requiredMonthlyContribution(plan);
    const scenario = {
      ...plan,
      contributionMinor: input.monthlyContribution === undefined ? required : toMinor(input.monthlyContribution),
    };
    const projected = projectedGoalAmount(scenario);
    const shortfall = plan.targetMinor - projected;
    const months = monthsToTarget(scenario);

    return {
      targetDate,
      monthsRemaining: plan.months,
      monthlyContribution: fromMinor(scenario.contributionMinor),
      assumptions: { annualReturnPercent: formatDecimal(plan.annualReturnBps, PERCENT_FRACTION_DIGITS) },
      targetAmount: fromMinor(plan.targetMinor),
      fundedAmount: fromMinor(plan.fundedMinor),
      requiredMonthlyContribution: fromMinor(required),
      projectedAmount: fromMinor(projected),
      shortfallAmount: fromMinor(shortfall > 0n ? shortfall : 0n),
      reachesTarget: shortfall <= 0n,
      estimatedCompletionDate: months === null ? null : addMonths(today, months),
      warnings: findWarnings(goal, plan.months, situation),
    };
  }

  private async find(goals: GoalRepository, id: string): Promise<GoalRow> {
    const goal = await goals.get(id);
    if (goal === undefined) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Tujuan tidak ditemukan.");
    return goal;
  }

  private async readSituation(): Promise<Situation> {
    const assessment = await this.riskAssessments.getLatest();
    return { today: todayInJakarta(), maxInstrumentRiskLevel: assessment?.maxInstrumentRiskLevel };
  }

  private async toGoal(row: GoalRow): Promise<Goal> {
    const [goal] = await this.toGoals([row]);
    if (goal === undefined) throw new Error("The goal was not mapped");
    return goal;
  }

  private async toGoals(rows: GoalRow[]): Promise<Goal[]> {
    if (rows.length === 0) return [];
    const situation = await this.readSituation();
    const linked = await this.goals.listLinkedTransactions(rows.map(({ id }) => id));
    const actions = toUnitActions(await this.goals.listCorporateActions());
    return rows.map((row) =>
      mapGoal(row, linked.filter(({ goalId }) => goalId === row.id).map(toGoalTransaction), actions, situation));
  }
}

function mapGoal(row: GoalRow, linked: GoalTransaction[], actions: UnitAction[], situation: Situation): Goal {
  const fundedMinor = calculateGoalFunding(linked, actions);
  const targetMinor = toMinor(row.targetAmount);
  const months = wholeMonthsUntil(situation.today, row.targetDate);
  const reached = fundedMinor >= targetMinor;
  const overdue = !reached && row.targetDate < situation.today;
  const isOpen = row.status === "active" || row.status === "paused";

  return {
    id: row.id,
    version: row.version,
    name: row.name,
    currency: "IDR",
    targetAmount: fromMinor(targetMinor),
    targetDate: row.targetDate,
    priority: row.priority,
    liquidityNeed: fromMinor(toMinor(row.liquidityNeed)),
    targetAllocation: row.targetAllocation as Goal["targetAllocation"],
    status: row.status as Goal["status"],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    archivedAt: row.archivedAt?.toISOString() ?? null,
    progress: {
      fundedAmount: fromMinor(fundedMinor),
      remainingAmount: fromMinor(reached ? 0n : targetMinor - fundedMinor),
      percent: formatDecimal(goalProgressBps(fundedMinor, targetMinor), PERCENT_FRACTION_DIGITS),
      reached,
    },
    plan: {
      monthsRemaining: months,
      overdue,
      requiredMonthlyContribution: overdue ? null : fromMinor(requiredMonthlyContribution({ fundedMinor, targetMinor, months })),
      assumptions: { annualReturnPercent: "0" },
    },
    // An overdue goal needs another date before its allocation can be judged.
    warnings: isOpen && !overdue ? findWarnings(row, months, situation) : [],
  };
}

export type GoalOperations = Pick<GoalService, "list" | "get" | "create" | "replace" | "archive" | "project">;
