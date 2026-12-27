import { z } from "zod";

import { AiProviderReferenceSchema, ExplanationFallbackSchema } from "./ai.js";
import { MetricUnitSchema } from "./metrics.js";
import { CandidateKindSchema, PurchaseLimitSchema, RecommendationFactTypeSchema, ScoreComponentSchema, ScoreGapSchema, ScoreMeasureSchema } from "./recommendation-terms.js";
import { AssetClassSchema, BehaviorSignalTypeSchema, createCursorPageSchema, CursorPaginationQuerySchema, MoneyAmountSchema, QuantityAmountSchema, UnitPriceSchema } from "./schemas.js";

/** What can be bought; cash is what remains when nothing is. */
export const InvestableAssetClassSchema = AssetClassSchema.exclude(["cash"]);
export type InvestableAssetClass = z.infer<typeof InvestableAssetClassSchema>;

const isUnique = (values: readonly string[]) => new Set(values.map((value) => value.toLowerCase())).size === values.length;
const uniqueList = <Item extends z.ZodType<string>>(item: Item, max: number) => z.array(item).min(1).max(max).refine(isUnique, "Setiap pilihan cukup disebut sekali.");

export const RecommendationConstraintsSchema = z.strictObject({
  /** Judges only these. The other rules still apply to them. */
  instrumentIds: uniqueList(z.uuid(), 20).nullable().default(null),
  /** On top of the ones in the settings. */
  excludedInstrumentIds: z.array(z.uuid()).max(50).refine(isUnique, "Setiap pilihan cukup disebut sekali.").default([]),
  /** Can only lower the limit of the risk profile. */
  maxRiskLevel: z.number().int().min(1).max(7).nullable().default(null),
  /** Part of the money that is already promised to another purchase. */
  committedPurchases: MoneyAmountSchema.default("0"),
});
export type RecommendationConstraints = z.infer<typeof RecommendationConstraintsSchema>;

export const CreateRecommendationRequestSchema = z.strictObject({
  /** Null for all active goals together. */
  goalId: z.uuid().nullable().default(null),
  /** What may be invested now. */
  amount: MoneyAmountSchema.refine((value) => /[1-9]/.test(value), "Nominal harus lebih dari nol."),
  /** Money that the user confirms is not needed for anything else. */
  confirmedFreeCash: MoneyAmountSchema,
  /** Left out for the date of the goal or, without a goal, the answer in the risk questionnaire. */
  horizonMonths: z.number().int().min(1).max(600).optional(),
  /** Null for every class. */
  assetClasses: uniqueList(InvestableAssetClassSchema, 6).nullable().default(null),
  constraints: RecommendationConstraintsSchema.prefault({}),
});
export type CreateRecommendationRequest = z.infer<typeof CreateRecommendationRequestSchema>;

export const RecommendationJobStatusSchema = z.enum(["pending", "evaluating", "synthesizing", "validating", "completed", "failed", "cancelled"]);
export type RecommendationJobStatus = z.infer<typeof RecommendationJobStatusSchema>;

/** In this order. A new attempt starts again at the first. */
export const RecommendationStageSchema = z.enum(["data", "eligibility", "scoring", "allocation", "explanation", "validation"]);
export type RecommendationStage = z.infer<typeof RecommendationStageSchema>;

export const RecommendationFailureSchema = z.enum(["timeout", "error"]);
export type RecommendationFailure = z.infer<typeof RecommendationFailureSchema>;

/** Counts up from 1 per job, without gaps. */
const sequence = z.number().int().positive();
const at = z.iso.datetime();

/** Something that happened to a job. It never says what the outcome may be. */
export const RecommendationJobEventSchema = z.discriminatedUnion("type", [
  /** The stage that begins. */
  z.strictObject({ type: z.literal("stage"), sequence, at, stage: RecommendationStageSchema }),
  /** An attempt failed; the next one starts by itself. */
  z.strictObject({ type: z.literal("retrying"), sequence, at, reason: RecommendationFailureSchema }),
  z.strictObject({ type: z.literal("completed"), sequence, at, recommendationId: z.uuid() }),
  z.strictObject({ type: z.literal("failed"), sequence, at, reason: RecommendationFailureSchema }),
  z.strictObject({ type: z.literal("cancelled"), sequence, at }),
]);
export type RecommendationJobEvent = z.infer<typeof RecommendationJobEventSchema>;

export const RecommendationJobSchema = z.strictObject({
  id: z.uuid(),
  status: RecommendationJobStatusSchema,
  requestedAt: z.iso.datetime(),
  completedAt: z.iso.datetime().nullable(),
  /** Set once the job is completed. */
  recommendationId: z.uuid().nullable(),
  /** All of them so far, the same as the event stream sends. */
  events: z.array(RecommendationJobEventSchema),
});
export type RecommendationJob = z.infer<typeof RecommendationJobSchema>;

export const RecommendationActionSchema = z.enum(["CONSIDER_BUY", "ACCUMULATE_CASH", "HOLD", "WATCH", "REVIEW", "INSUFFICIENT_DATA"]);
export type RecommendationAction = z.infer<typeof RecommendationActionSchema>;

export const ConfidenceLevelSchema = z.enum(["low", "medium", "high"]);
export type ConfidenceLevel = z.infer<typeof ConfidenceLevelSchema>;

/** One claim, with the facts that prove it. */
export const RecommendationStatementSchema = z.strictObject({
  /** The kind of claim; more than one can have the same. */
  code: z.string().min(1).max(64),
  text: z.string().min(1).max(600),
  factIds: z.array(z.uuid()),
});
export type RecommendationStatement = z.infer<typeof RecommendationStatementSchema>;

export const RecommendedInstrumentSchema = z.strictObject({
  id: z.uuid(),
  assetClass: AssetClassSchema,
  symbol: z.string().nullable(),
  name: z.string(),
});
export type RecommendedInstrument = z.infer<typeof RecommendedInstrumentSchema>;

export const RecommendedPurchaseSchema = z.strictObject({
  instrument: RecommendedInstrumentSchema,
  /** An estimate for a fund: its price is only known after the order. */
  quantity: QuantityAmountSchema,
  unitPrice: UnitPriceSchema,
  amount: MoneyAmountSchema,
  /** Set apart in case the price rises before the order is carried out. */
  priceBuffer: MoneyAmountSchema,
  fee: MoneyAmountSchema,
  /** The most that it takes: amount, buffer, and fee. */
  total: MoneyAmountSchema,
  minimumOrder: MoneyAmountSchema,
  lotSize: QuantityAmountSchema,
  /** What keeps the amount from being larger. */
  limitedBy: PurchaseLimitSchema,
});
export type RecommendedPurchase = z.infer<typeof RecommendedPurchaseSchema>;

const ScoreSchema = z.string().regex(/^\d{1,3}(\.\d{1,4})?$/);

export const CandidateScoreSchema = z.strictObject({
  /** Points out of 100. They only mean something next to those of the same kind. */
  total: ScoreSchema,
  kind: CandidateKindSchema,
  rank: z.number().int().positive(),
  completeness: ScoreSchema,
  confidence: ConfidenceLevelSchema,
  components: z.array(z.strictObject({
    component: ScoreComponentSchema,
    /** Percentage of the total. */
    weight: z.number(),
    /** Null when nothing of it is known. */
    score: ScoreSchema.nullable(),
    completeness: z.number(),
    measures: z.array(z.strictObject({
      measure: ScoreMeasureSchema,
      weight: z.number(),
      value: z.string().nullable(),
      score: ScoreSchema.nullable(),
      factId: z.uuid().nullable(),
      gap: ScoreGapSchema.nullable(),
    })),
  })),
});
export type CandidateScore = z.infer<typeof CandidateScoreSchema>;

export const RecommendationCandidateSchema = z.strictObject({
  instrument: RecommendedInstrumentSchema,
  eligible: z.boolean(),
  /** Everything that rules it out; empty when it was let through. */
  reasons: z.array(z.strictObject({ code: z.string(), actual: z.string(), limit: z.string().nullable(), text: z.string() })),
  /** What it took to buy it at that moment; null for what was not known. */
  terms: z.strictObject({
    /** Least money for one purchase, before fees. */
    minimumPurchase: MoneyAmountSchema.nullable(),
    lotSize: QuantityAmountSchema.nullable(),
    price: z.strictObject({ unitPrice: UnitPriceSchema, asOf: z.iso.datetime(), source: z.string() }).nullable(),
  }),
  /** Null for what was ruled out: a score never makes up for a limit. */
  score: CandidateScoreSchema.nullable(),
});
export type RecommendationCandidate = z.infer<typeof RecommendationCandidateSchema>;

export const RecommendationFactSchema = z.strictObject({
  id: z.uuid(),
  type: RecommendationFactTypeSchema,
  value: z.string(),
  unit: z.union([MetricUnitSchema, z.enum(["level", "months"])]).nullable(),
  /** Null for something about the user. */
  instrumentId: z.uuid().nullable(),
  /** The asset class or the issuer that it is about; null for everything else. */
  subject: z.string().nullable(),
  asOf: z.iso.datetime(),
  receivedAt: z.iso.datetime(),
  formulaVersion: z.string(),
  /** Where the price behind it came from; null when there is none. */
  source: z.string().nullable(),
});
export type RecommendationFact = z.infer<typeof RecommendationFactSchema>;

export const RecommendationSavingSchema = z.strictObject({
  purpose: z.enum(["emergency_fund", "purchase"]),
  instrument: RecommendedInstrumentSchema.nullable(),
  /** What has to be there in all. */
  requiredAmount: MoneyAmountSchema,
  missingAmount: MoneyAmountSchema,
  /** At the monthly budget; null when nothing is added every month. */
  months: z.number().int().nonnegative().nullable(),
});
export type RecommendationSaving = z.infer<typeof RecommendationSavingSchema>;

export const RecommendationSchema = z.strictObject({
  id: z.uuid(),
  jobId: z.uuid(),
  createdAt: z.iso.datetime(),
  action: RecommendationActionSchema,
  summary: z.string().min(1),
  request: z.strictObject({
    /** Null for all active goals together, or when the goal is gone. */
    goal: z.strictObject({ id: z.uuid(), name: z.string() }).nullable(),
    amount: MoneyAmountSchema,
    confirmedFreeCash: MoneyAmountSchema,
    horizonMonths: z.number().int().nonnegative(),
    assetClasses: z.array(InvestableAssetClassSchema).nullable(),
    constraints: RecommendationConstraintsSchema,
  }),
  currency: z.literal("IDR"),
  investableCash: MoneyAmountSchema,
  /** What is left of it after the purchases. */
  remainingCash: MoneyAmountSchema,
  purchases: z.array(RecommendedPurchaseSchema).max(3),
  /** Only when saving comes first. */
  saving: RecommendationSavingSchema.nullable(),
  reasons: z.array(RecommendationStatementSchema).min(1),
  risks: z.array(RecommendationStatementSchema),
  assumptions: z.array(RecommendationStatementSchema),
  /** Everything here was let through as well. */
  alternatives: z.array(z.strictObject({ instrument: RecommendedInstrumentSchema, text: z.string(), factIds: z.array(z.uuid()) })).max(3),
  /** What would make this no longer hold. */
  invalidationTriggers: z.array(RecommendationStatementSchema).min(1),
  confidence: z.strictObject({ level: ConfidenceLevelSchema, reasons: z.array(RecommendationStatementSchema).min(1) }),
  /** What patterns in the user's own decisions changed or ask for here. Empty when none did. */
  behavior: z.array(z.strictObject({ signalId: z.uuid(), type: BehaviorSignalTypeSchema, text: z.string().min(1).max(600) })),
  /** Accepting before this moment takes a reason; null when there is nothing to wait for. */
  pausedUntil: z.iso.datetime().nullable(),
  /** Day on which to look at this again at the latest. */
  reviewOn: z.iso.date(),
  /** Until when its prices are current; null when it uses none. */
  freshUntil: z.iso.datetime().nullable(),
  /** The oldest and the newest price; null when it uses none. */
  pricesFrom: z.strictObject({ oldest: z.iso.datetime(), newest: z.iso.datetime() }).nullable(),
  candidates: z.array(RecommendationCandidateSchema),
  facts: z.array(RecommendationFactSchema),
  /** Who put the decision into words. The decision itself is always made by Iuno. */
  explanation: z.discriminatedUnion("writtenBy", [
    z.strictObject({ writtenBy: z.literal("ai"), provider: AiProviderReferenceSchema }),
    z.strictObject({ writtenBy: z.literal("iuno"), reason: ExplanationFallbackSchema }),
  ]),
  versions: z.strictObject({
    /** This one and the next three are null when no AI took part. */
    model: z.string().nullable(),
    prompt: z.string().nullable(),
    /** The shape that the model had to answer in. */
    answer: z.string().nullable(),
    validator: z.string().nullable(),
    policy: z.string(),
    formula: z.string(),
    schema: z.string(),
    snapshot: z.string(),
  }),
  disclaimer: z.strictObject({ version: z.string(), text: z.string() }),
});
export type Recommendation = z.infer<typeof RecommendationSchema>;

export const RecommendationListItemSchema = z.strictObject({
  id: z.uuid(),
  jobId: z.uuid(),
  createdAt: z.iso.datetime(),
  action: RecommendationActionSchema,
  summary: z.string(),
  confidence: ConfidenceLevelSchema,
  goal: z.strictObject({ id: z.uuid(), name: z.string() }).nullable(),
  amount: MoneyAmountSchema,
  investableCash: MoneyAmountSchema,
  remainingCash: MoneyAmountSchema,
  /** As in the recommendation itself. */
  pricesFrom: RecommendationSchema.shape.pricesFrom,
  freshUntil: RecommendationSchema.shape.freshUntil,
});
export type RecommendationListItem = z.infer<typeof RecommendationListItemSchema>;

export const RecommendationPageSchema = createCursorPageSchema(RecommendationListItemSchema);
export type RecommendationPage = z.infer<typeof RecommendationPageSchema>;

export const RecommendationQuerySchema = CursorPaginationQuerySchema.extend({
  action: RecommendationActionSchema.optional(),
});
export type RecommendationQuery = z.infer<typeof RecommendationQuerySchema>;

export const RecommendationParamsSchema = z.strictObject({ recommendationId: z.uuid() });
export const RecommendationJobParamsSchema = z.strictObject({ jobId: z.uuid() });
