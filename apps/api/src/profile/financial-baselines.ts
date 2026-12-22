import {
  MoneyAmountSchema,
  PROBLEM_CODES,
  type CreateFinancialBaseline,
  type CursorPage,
  type CursorPaginationQuery,
  type FinancialBaseline,
} from "@iuno/contracts";
import type { FinancialProfileRepository, FinancialProfileRow } from "@iuno/db";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { budgetExceedsSurplus, defaultEmergencyFundTarget } from "@iuno/domain/profile";

import { decodeCursor, encodeCursor } from "../http/cursor.js";
import { ApiError } from "../http/errors.js";
import { assertIfMatch } from "../http/etag.js";
import type { MutationContext } from "../http/idempotency.js";

const toMinor = (value: string) => parseDecimal(value, MONEY_FRACTION_DIGITS);
const fromMinor = (value: bigint) => formatDecimal(value, MONEY_FRACTION_DIGITS);
const canonical = (value: string) => fromMinor(toMinor(value));

function invalidField(field: keyof CreateFinancialBaseline, message: string) {
  return new ApiError(PROBLEM_CODES.validationError, message, [
    { path: ["body", field], code: "custom", message },
  ]);
}

function mapBaseline(row: FinancialProfileRow): FinancialBaseline {
  const warnings: FinancialBaseline["warnings"] = [];
  if (budgetExceedsSurplus({
    monthlyIncomeMinor: toMinor(row.monthlyIncome),
    monthlyExpensesMinor: toMinor(row.monthlyExpenses),
    investableBudgetMinor: toMinor(row.investableBudget),
  })) {
    warnings.push({
      code: "BUDGET_EXCEEDS_SURPLUS",
      field: "investableBudget",
      message: "Budget investasi melebihi sisa pemasukan setelah pengeluaran.",
    });
  }

  return {
    id: row.id,
    version: row.version,
    currency: row.currency as FinancialBaseline["currency"],
    monthlyIncome: canonical(row.monthlyIncome),
    monthlyExpenses: canonical(row.monthlyExpenses),
    totalDebt: canonical(row.totalDebt),
    emergencyFundCurrent: canonical(row.emergencyFundCurrent),
    emergencyFundTarget: canonical(row.emergencyFundTarget),
    emergencyFundTargetIsDefault: row.emergencyFundTargetIsDefault,
    investableBudget: canonical(row.investableBudget),
    liquidityNeed: canonical(row.liquidityNeed),
    effectiveFrom: row.effectiveFrom.toISOString(),
    effectiveTo: row.effectiveTo?.toISOString() ?? null,
    recordedAt: row.recordedAt.toISOString(),
    warnings,
  };
}

export class FinancialBaselineService {
  constructor(private readonly profiles: FinancialProfileRepository) {}

  create(input: CreateFinancialBaseline, context: MutationContext): Promise<FinancialBaseline> {
    const { emergencyFundTarget, effectiveFrom, ...amounts } = input;
    const target = emergencyFundTarget
      ?? fromMinor(defaultEmergencyFundTarget(toMinor(input.monthlyExpenses)));
    if (!MoneyAmountSchema.safeParse(target).success) {
      throw invalidField("monthlyExpenses", "Pengeluaran bulanan terlalu besar.");
    }

    return this.profiles.withAppendTransaction(context, async (profiles) => {
      const latest = await profiles.getLatest();
      assertIfMatch(context.ifMatch, latest ?? { version: 0 });

      // Read after the lock was acquired, so it is later than every version.
      const now = await profiles.readClock();
      const startsAt = effectiveFrom === undefined
        ? new Date(Math.max(now.getTime(), (latest?.effectiveFrom.getTime() ?? 0) + 1))
        : new Date(effectiveFrom);
      if (effectiveFrom !== undefined && startsAt > now) {
        throw invalidField("effectiveFrom", "Tanggal berlaku tidak boleh di masa depan.");
      }
      if (latest !== undefined && startsAt <= latest.effectiveFrom) {
        throw invalidField(
          "effectiveFrom",
          "Tanggal berlaku harus setelah tanggal berlaku versi sebelumnya.",
        );
      }

      return mapBaseline(await profiles.append({
        ...amounts,
        emergencyFundTarget: target,
        emergencyFundTargetIsDefault: emergencyFundTarget === undefined,
        effectiveFrom: startsAt,
      }, latest, now));
    });
  }

  async getCurrent(): Promise<FinancialBaseline> {
    // No version starts in the future, so the open one is in effect now.
    const latest = await this.profiles.getLatest();
    if (latest === undefined) {
      throw new ApiError(PROBLEM_CODES.resourceNotFound, "Kondisi keuangan belum diisi.");
    }
    return mapBaseline(latest);
  }

  /**
   * The baseline in effect at `at`, or undefined before the first one. Pass
   * `knownAt` to reconstruct a past decision from what was recorded by then.
   */
  async findEffective(at: Date, knownAt?: Date): Promise<FinancialBaseline | undefined> {
    const row = await this.profiles.findEffective(at, knownAt);
    return row && mapBaseline(row);
  }

  async list({ cursor, limit }: CursorPaginationQuery): Promise<CursorPage<FinancialBaseline>> {
    const rows = await this.profiles.list({
      beforeVersion: cursor === undefined ? undefined : readCursor(cursor),
      limit: limit + 1,
    });
    const items = rows.slice(0, limit).map(mapBaseline);
    const last = rows.length > limit ? items.at(-1) : undefined;
    return {
      items,
      pageInfo: {
        nextCursor: last === undefined ? null : encodeCursor([String(last.version)]),
        hasNextPage: last !== undefined,
      },
    };
  }
}

function readCursor(cursor: string): number {
  const [version = "", ...rest] = decodeCursor(cursor);
  if (rest.length > 0 || !/^[1-9]\d{0,8}$/.test(version)) {
    throw new ApiError(PROBLEM_CODES.invalidCursor);
  }
  return Number(version);
}

export type FinancialBaselineOperations = Pick<
  FinancialBaselineService,
  "create" | "getCurrent" | "list"
>;
