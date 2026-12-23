import { z } from "zod";

import { MetricGapSchema } from "./metrics.js";
import { AssetClassSchema, PortfolioHoldingSchema } from "./schemas.js";

/** Percentage with at most two decimals between these two. */
const percentBetween = (minimum: number, maximum: number) => z.string()
  .regex(/^-?(?:0|[1-9]\d{0,2})(?:\.\d{1,2})?$/, "Use a percentage such as 12.5 or -1")
  .refine((percent) => Number(percent) >= minimum && Number(percent) <= maximum, `Isi antara ${minimum} dan ${maximum}.`.replaceAll("-", "−"));

/** What to change. Whatever is left out stays as it is. */
export const ScenarioParametersSchema = z.strictObject({
  /** Percentage points that market interest rates change. */
  rateChange: percentBetween(-5, 5).default("0"),
  /** How far stock prices fall. Other classes fall by a part of it. */
  marketDropPercent: percentBetween(0, 90).default("0"),
  /** Part of the income that is lost, for `incomeDropMonths`. */
  incomeDropPercent: percentBetween(0, 100).default("0"),
  incomeDropMonths: z.number().int().min(1).max(24).default(3),
  /** Change of what is invested each month. */
  contributionChangePercent: percentBetween(-100, 200).default("0"),
});
export type ScenarioParameters = z.infer<typeof ScenarioParametersSchema>;

export const ScenarioAssumptionsSchema = z.strictObject({
  /** The same version always has the same numbers. */
  version: z.string().min(1),
  /** How far each class falls, in percent of the fall of stock prices. */
  marketSensitivity: z.record(AssetClassSchema, z.string()),
  /** Yearly return that goals are planned with. */
  annualReturnPercent: z.string(),
});
export type ScenarioAssumptions = z.infer<typeof ScenarioAssumptionsSchema>;

export const ScenarioPresetSchema = z.strictObject({
  id: z.enum(["rate_up", "rate_down", "market_correction", "market_crash", "income_loss", "contribution_halved", "crisis"]),
  name: z.string().min(1),
  description: z.string().min(1),
  parameters: ScenarioParametersSchema,
});
export type ScenarioPreset = z.infer<typeof ScenarioPresetSchema>;

const LimitsSchema = z.strictObject({ minimum: z.number(), maximum: z.number() });

export const ScenarioOptionsSchema = z.strictObject({
  assumptions: ScenarioAssumptionsSchema,
  limits: z.record(ScenarioParametersSchema.keyof(), LimitsSchema),
  presets: z.array(ScenarioPresetSchema).min(1),
});
export type ScenarioOptions = z.infer<typeof ScenarioOptionsSchema>;

export const ScenarioRateEffectSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("applied"), changePercent: z.string(), durationYears: z.string() }),
  /** Its value does not follow interest rates. */
  z.strictObject({ status: z.literal("unaffected") }),
  /** It may well react, but nothing says how much. */
  z.strictObject({ status: z.literal("not_modelled") }),
  z.strictObject({ status: z.literal("unavailable"), reason: MetricGapSchema }),
]);
export type ScenarioRateEffect = z.infer<typeof ScenarioRateEffectSchema>;

export const ScenarioHoldingSchema = z.strictObject({
  instrumentId: z.uuid(),
  assetClass: AssetClassSchema,
  symbol: z.string().nullable(),
  name: z.string(),
  priceQuality: PortfolioHoldingSchema.shape.priceQuality,
  before: z.string(),
  /** Without the change of interest rates while that is unavailable. */
  after: z.string(),
  change: z.string(),
  marketDropPercent: z.string(),
  /** Null when the scenario leaves interest rates alone. */
  rateEffect: ScenarioRateEffectSchema.nullable(),
});
export type ScenarioHolding = z.infer<typeof ScenarioHoldingSchema>;

const ExposureSchema = z.strictObject({ value: z.string(), percent: z.string(), isAboveLimit: z.boolean() });

const ScenarioGoalSideSchema = z.strictObject({
  /** At what it cost; it falls by the same percentage as what was bought. */
  fundedAmount: z.string(),
  /** Of the target, rounded down. */
  fundedPercent: z.string(),
  /** Null while the goal is overdue, like everything below. */
  requiredMonthlyContribution: z.string().nullable(),
  /** At the target date. Also null without a financial profile. */
  projectedAmount: z.string().nullable(),
  shortfallAmount: z.string().nullable(),
  reachesTarget: z.boolean().nullable(),
});
export type ScenarioGoalSide = z.infer<typeof ScenarioGoalSideSchema>;

const ScenarioCashFlowSideSchema = z.strictObject({
  monthlyIncome: z.string(),
  /** While the income is lower. */
  monthlyContribution: z.string(),
  /** Taken from the emergency fund each month. */
  monthlyShortage: z.string(),
  /** Once the income is back. */
  emergencyFund: z.string(),
  /** Months of expenses, rounded down; null without expenses. */
  emergencyFundMonths: z.string().nullable(),
  /** Full months until it is empty; null when it lasts. */
  emptyAfterMonths: z.number().int().min(0).nullable(),
  /** What it could not pay. */
  unpaidAmount: z.string(),
});
export type ScenarioCashFlowSide = z.infer<typeof ScenarioCashFlowSideSchema>;

const ScenarioEligibilitySideSchema = z.strictObject({
  /** `money_market` while the emergency fund still has to grow. */
  allows: z.enum(["everything", "money_market", "nothing"]),
  /** Of one month of contributions. */
  investableCash: z.string(),
  reasons: z.array(z.enum(["emergency_fund_below_floor", "emergency_fund_below_target", "no_investable_cash"])),
});
export type ScenarioEligibilitySide = z.infer<typeof ScenarioEligibilitySideSchema>;

const beforeAndAfter = <Side extends z.ZodType>(side: Side) => ({ before: side, after: side });

/** Every `before` is the present situation, so that without a change both are the same. */
export const ScenarioResultSchema = z.strictObject({
  currency: z.literal("IDR"),
  calculatedAt: z.iso.datetime({ offset: true }),
  parameters: ScenarioParametersSchema,
  assumptions: ScenarioAssumptionsSchema,
  portfolio: z.strictObject({
    ...beforeAndAfter(z.string()),
    change: z.string(),
    /** Null while there is no portfolio to compare with. */
    changePercent: z.string().nullable(),
    /** Present value of the holdings whose change of interest rates is unavailable. */
    uncertainValue: z.string(),
    allocation: z.array(z.strictObject({ assetClass: AssetClassSchema, limitPercent: z.string().nullable(), ...beforeAndAfter(ExposureSchema) })),
    /** Largest change first. */
    holdings: z.array(ScenarioHoldingSchema),
  }),
  /** The active ones, in the order in which they get their money. */
  goals: z.array(z.strictObject({
    id: z.uuid(),
    name: z.string(),
    targetAmount: z.string(),
    targetDate: z.iso.date(),
    ...beforeAndAfter(ScenarioGoalSideSchema),
  })),
  /** Null without a financial profile. */
  cashFlow: z.strictObject({ monthlyExpenses: z.string(), emergencyFundTarget: z.string(), ...beforeAndAfter(ScenarioCashFlowSideSchema) }).nullable(),
  /** Null without a financial profile. */
  eligibility: z.strictObject(beforeAndAfter(ScenarioEligibilitySideSchema)).nullable(),
});
export type ScenarioResult = z.infer<typeof ScenarioResultSchema>;
