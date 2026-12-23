import { InvestableAssetClassSchema, type CreateRecommendationRequest, type FinancialBaseline, type Goal, type InvestableAssetClass, type RiskAssessment } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { MONTHS_UNTIL_USE } from "@iuno/domain/eligibility";
import { wholeMonthsUntil } from "@iuno/domain/goals";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { z } from "zod";
import { signOf, todayInJakarta } from "@/lib/format";
import type { RequestStart } from "./request-address";

export const ASSET_CLASSES = InvestableAssetClassSchema.options;
export const MAX_INSTRUMENTS = 20;
export const MAX_EXCLUDED = 50;
const MAX_HORIZON_MONTHS = 600;

/** What a select holds for "no choice": it cannot hold an empty text. */
export const ALL_GOALS = "all";
export const PROFILE_LIMIT = "profile";

/** Everything is text as it was typed. */
export type RequestValues = {
  goalId: string;
  amount: string;
  confirmedFreeCash: string;
  committedPurchases: string;
  horizonMonths: string;
  assetClasses: InvestableAssetClass[];
  /** Empty for the whole catalog. */
  instrumentIds: string[];
  excludedInstrumentIds: string[];
  maxRiskLevel: string;
};

const toMinor = (value: string) => parseDecimal(value, MONEY_FRACTION_DIGITS);
const canonicalMoney = (value: string) => formatDecimal(toMinor(value), MONEY_FRACTION_DIGITS);

/** A goal that the API accepts: active, with a date that has not passed. */
export const isUsable = ({ status, targetDate }: Goal) => status === "active" && targetDate > todayInJakarta();

/** Months until the money is needed when the user does not say so. */
export function plannedMonths(goal: Goal | undefined, answers: RiskAssessment["answers"]): number {
  if (goal !== undefined) return wholeMonthsUntil(todayInJakarta(), goal.targetDate);
  return MONTHS_UNTIL_USE[answers.time_until_use as keyof typeof MONTHS_UNTIL_USE] ?? 0;
}

export type Horizon = { planned: number; isFromGoal: boolean };

const isPlanned = (months: string, { planned }: Horizon) => months === "" || months === String(planned);

/** A goal's date is the latest the money can be needed; without a goal any horizon will do. */
export const createRequestSchema = (horizon: Horizon) => z.object({
  goalId: z.string(),
  amount: z.string().min(1, "Isi nominal yang ingin diinvestasikan.").refine((value) => value === "" || signOf(value) > 0, "Nominalnya harus lebih dari nol."),
  confirmedFreeCash: z.string().min(1, "Isi kas bebasmu, atau 0 kalau tidak ada."),
  committedPurchases: z.string(),
  horizonMonths: z.string().trim().superRefine((months, context) => {
    if (isPlanned(months, horizon)) return;
    const most = horizon.isFromGoal ? horizon.planned : MAX_HORIZON_MONTHS;
    if (/^\d{1,3}$/.test(months) && Number(months) >= 1 && Number(months) <= most) return;
    context.addIssue({
      code: "custom",
      message: !horizon.isFromGoal ? `Isi 1 sampai ${MAX_HORIZON_MONTHS} bulan.`
        : most === 0 ? "Tujuan ini kurang dari sebulan lagi. Kosongkan isian ini."
          : `Isi 1 sampai ${most} bulan, paling lama sampai tanggal tujuanmu.`,
    });
  }),
  assetClasses: z.array(InvestableAssetClassSchema).min(1, "Pilih paling sedikit satu kelas aset."),
  instrumentIds: z.array(z.string()),
  excludedInstrumentIds: z.array(z.string()),
  maxRiskLevel: z.string(),
}).superRefine(({ amount, confirmedFreeCash }, context) => {
  if (amount === "" || confirmedFreeCash === "" || toMinor(amount) <= toMinor(confirmedFreeCash)) return;
  context.addIssue({ code: "custom", path: ["amount"], message: "Nominal ini melebihi kas bebasmu. Kurangi nominalnya, atau periksa lagi kas bebasnya." });
});

/** What the form starts with: the link first, then what is on record. */
export function startValues(start: RequestStart, { goals, baseline, answers, instrumentIds }: { goals: readonly Goal[]; baseline: FinancialBaseline; answers: RiskAssessment["answers"]; instrumentIds: readonly string[] }): RequestValues {
  const goal = goals.find(({ id }) => id === start.goalId) ?? (start.goalId === undefined && goals.length === 1 ? goals[0] : undefined);
  return {
    goalId: goal?.id ?? ALL_GOALS,
    amount: start.amount ?? (signOf(baseline.investableBudget) > 0 ? baseline.investableBudget : ""),
    // The user has to confirm this each time.
    confirmedFreeCash: "",
    committedPurchases: "",
    horizonMonths: String(plannedMonths(goal, answers)),
    assetClasses: start.assetClasses?.length ? [...start.assetClasses] : [...ASSET_CLASSES],
    instrumentIds: [...instrumentIds],
    excludedInstrumentIds: [],
    maxRiskLevel: PROFILE_LIMIT,
  };
}

export function toRequest(values: RequestValues, horizon: Horizon): CreateRecommendationRequest {
  const { goalId, amount, confirmedFreeCash, committedPurchases, horizonMonths, assetClasses, instrumentIds, excludedInstrumentIds, maxRiskLevel } = values;
  const isWholeCatalog = instrumentIds.length === 0;
  return {
    goalId: goalId === ALL_GOALS ? null : goalId,
    amount: canonicalMoney(amount),
    confirmedFreeCash: canonicalMoney(confirmedFreeCash),
    ...(isPlanned(horizonMonths, horizon) ? {} : { horizonMonths: Number(horizonMonths) }),
    // Chosen instruments have a class of their own, and those choices are not on screen then.
    assetClasses: isWholeCatalog && assetClasses.length < ASSET_CLASSES.length ? assetClasses : null,
    constraints: {
      instrumentIds: isWholeCatalog ? null : instrumentIds,
      excludedInstrumentIds: isWholeCatalog ? excludedInstrumentIds : [],
      maxRiskLevel: maxRiskLevel === PROFILE_LIMIT ? null : Number(maxRiskLevel),
      committedPurchases: canonicalMoney(committedPurchases || "0"),
    },
  };
}
