import { z } from "zod";

export const ApiMetadataSchema = z.strictObject({
  name: z.literal("Iuno Investment Assistant API"),
  apiVersion: z.literal("v1"),
  status: z.literal("available"),
});

export type ApiMetadata = z.infer<typeof ApiMetadataSchema>;

export const HealthResponseSchema = z.strictObject({
  status: z.literal("ok"),
  service: z.literal("iuno-api"),
  apiVersion: z.literal("v1"),
  timestamp: z.iso.datetime({ offset: true }),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ReadinessResponseSchema = HealthResponseSchema.extend({
  status: z.literal("ready"),
});

export type ReadinessResponse = z.infer<typeof ReadinessResponseSchema>;

/** What the sign-in page can offer. Public, so it never names the owner. */
export const SignInOptionsSchema = z.strictObject({
  /** The owner has no account yet; it can be created once. */
  registrationOpen: z.boolean(),
  /** At least one passkey is registered. */
  passkey: z.boolean(),
  google: z.boolean(),
});

export type SignInOptions = z.infer<typeof SignInOptionsSchema>;

const problemCodeValues = [
  "ROUTE_NOT_FOUND",
  "MALFORMED_JSON",
  "PAYLOAD_TOO_LARGE",
  "VALIDATION_ERROR",
  "INVALID_CURSOR",
  "CORS_ORIGIN_DENIED",
  "AUTHENTICATION_REQUIRED",
  "REAUTHENTICATION_REQUIRED",
  "CONSENT_REQUIRED",
  "RATE_LIMIT_EXCEEDED",
  "RESOURCE_NOT_FOUND",
  "IDEMPOTENCY_CONFLICT",
  "IDEMPOTENCY_IN_PROGRESS",
  "PRECONDITION_FAILED",
  "PORTFOLIO_CONFLICT",
  "PROFILE_INCOMPLETE",
  "JOB_CONFLICT",
  "SIGNAL_CONFLICT",
  "REVIEW_CONFLICT",
  "CONFIRMATION_REQUIRED",
  "JOURNAL_UNAVAILABLE",
  "ASSISTANT_UNAVAILABLE",
  "SERVICE_UNAVAILABLE",
  "INTERNAL_SERVER_ERROR",
] as const;

export const ProblemCodeSchema = z.enum(problemCodeValues);
export type ProblemCode = z.infer<typeof ProblemCodeSchema>;

export const PROBLEM_CODES = {
  routeNotFound: "ROUTE_NOT_FOUND",
  malformedJson: "MALFORMED_JSON",
  payloadTooLarge: "PAYLOAD_TOO_LARGE",
  validationError: "VALIDATION_ERROR",
  invalidCursor: "INVALID_CURSOR",
  corsOriginDenied: "CORS_ORIGIN_DENIED",
  authenticationRequired: "AUTHENTICATION_REQUIRED",
  reauthenticationRequired: "REAUTHENTICATION_REQUIRED",
  consentRequired: "CONSENT_REQUIRED",
  rateLimitExceeded: "RATE_LIMIT_EXCEEDED",
  resourceNotFound: "RESOURCE_NOT_FOUND",
  idempotencyConflict: "IDEMPOTENCY_CONFLICT",
  idempotencyInProgress: "IDEMPOTENCY_IN_PROGRESS",
  preconditionFailed: "PRECONDITION_FAILED",
  portfolioConflict: "PORTFOLIO_CONFLICT",
  profileIncomplete: "PROFILE_INCOMPLETE",
  jobConflict: "JOB_CONFLICT",
  signalConflict: "SIGNAL_CONFLICT",
  reviewConflict: "REVIEW_CONFLICT",
  confirmationRequired: "CONFIRMATION_REQUIRED",
  /** Nobody can read or write the journal until its key is on the server. */
  journalUnavailable: "JOURNAL_UNAVAILABLE",
  assistantUnavailable: "ASSISTANT_UNAVAILABLE",
  serviceUnavailable: "SERVICE_UNAVAILABLE",
  internalServerError: "INTERNAL_SERVER_ERROR",
} as const satisfies Record<string, ProblemCode>;

export const ValidationIssueSchema = z.strictObject({
  path: z.array(z.union([z.string(), z.number().int()])),
  code: z.string().min(1),
  message: z.string().min(1),
});

export type ValidationIssue = z.infer<typeof ValidationIssueSchema>;

export const ProblemDetailsSchema = z.strictObject({
  type: z.string().min(1),
  title: z.string().min(1),
  status: z.number().int().min(400).max(599),
  detail: z.string().min(1),
  instance: z.string().startsWith("/"),
  code: ProblemCodeSchema,
  errors: z.array(ValidationIssueSchema).min(1).optional(),
});

export type ProblemDetails = z.infer<typeof ProblemDetailsSchema>;

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export const CursorTokenSchema = z
  .string()
  .min(1)
  .max(1024)
  .regex(/^[A-Za-z0-9_-]+$/, "Cursor must be a base64url token");

const PageSizeSchema = z.preprocess(
  (value) => {
    if (typeof value === "string" && /^\d+$/.test(value)) {
      return Number(value);
    }

    return value;
  },
  z.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
);

export const CursorPaginationQuerySchema = z.strictObject({
  cursor: CursorTokenSchema.optional(),
  limit: PageSizeSchema,
});

export type CursorPaginationQuery = z.infer<
  typeof CursorPaginationQuerySchema
>;

export const CursorPageInfoSchema = z.strictObject({
  nextCursor: CursorTokenSchema.nullable(),
  hasNextPage: z.boolean(),
});

export type CursorPageInfo = z.infer<typeof CursorPageInfoSchema>;

export function createCursorPageSchema<ItemSchema extends z.ZodType>(
  itemSchema: ItemSchema,
) {
  return z.strictObject({
    items: z.array(itemSchema),
    pageInfo: CursorPageInfoSchema,
  });
}

export type CursorPage<Item> = {
  items: Item[];
  pageInfo: CursorPageInfo;
};

export const CursorPayloadSchema = z.strictObject({
  version: z.literal(1),
  values: z.array(z.string().min(1).max(256)).min(1).max(4),
});

export type CursorPayload = z.infer<typeof CursorPayloadSchema>;

export const PortfolioTransactionTypeSchema = z.enum([
  "buy",
  "sell",
  "subscription",
  "redemption",
  "dividend",
  "coupon",
  "fee",
  "tax",
  "cash_deposit",
  "cash_withdrawal",
]);

export type PortfolioTransactionType = z.infer<
  typeof PortfolioTransactionTypeSchema
>;

export const AssetClassSchema = z.enum([
  "cash",
  "money_market_fund",
  "bond_fund",
  "equity_fund",
  "government_bond",
  "corporate_bond",
  "equity",
]);

export type AssetClass = z.infer<typeof AssetClassSchema>;

export const MoneyAmountSchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,17})(\.\d{1,2})?$/, "Use a non-negative decimal with at most 2 fraction digits");

/** Price or NAV per unit. Funds publish more decimals than money amounts use. */
export const UnitPriceSchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,17})(\.\d{1,8})?$/, "Use a non-negative decimal with at most 8 fraction digits");

export const QuantityAmountSchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,15})(\.\d{1,6})?$/, "Use a non-negative decimal with at most 6 fraction digits")
  .refine((value) => Number(value) > 0, "Quantity must be greater than zero");

export const PortfolioInstrumentSchema = z.strictObject({
  id: z.uuid(),
  externalId: z.string().min(1).max(160),
  assetClass: AssetClassSchema,
  symbol: z.string().min(1).max(32).nullable(),
  name: z.string().min(1).max(160),
  issuerOrManager: z.string().min(1).max(160),
  currency: z.string().regex(/^[A-Z]{3}$/),
  status: z.enum(["active", "suspended", "matured", "delisted", "unavailable"]),
});

export type PortfolioInstrument = z.infer<typeof PortfolioInstrumentSchema>;

export const ManualInstrumentSchema = z.strictObject({
  externalId: z.string().min(1).max(160),
  assetClass: AssetClassSchema.exclude(["cash"]),
  symbol: z.string().trim().min(1).max(32).optional(),
  name: z.string().trim().min(2).max(160),
  issuerOrManager: z.string().trim().min(2).max(160).default("Dicatat manual"),
});

export type ManualInstrument = z.infer<typeof ManualInstrumentSchema>;

/** What is written down about a transaction, without the rules that depend on its type. */
export const TransactionFieldsSchema = z.strictObject({
  type: PortfolioTransactionTypeSchema,
  instrumentId: z.uuid().optional(),
  instrument: ManualInstrumentSchema.optional(),
  goalId: z.uuid().optional(),
  /** The accepted recommendation that this follows. */
  recommendationId: z.uuid().optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).default("IDR"),
  quantity: QuantityAmountSchema.optional(),
  unitPrice: UnitPriceSchema.optional(),
  grossAmount: MoneyAmountSchema,
  feeAmount: MoneyAmountSchema.default("0"),
  taxAmount: MoneyAmountSchema.default("0"),
  occurredAt: z.iso.datetime({ offset: true }),
  notes: z.string().trim().max(500).optional(),
});

/** The types that are about one instrument. */
export const INSTRUMENT_TRANSACTION_TYPES: ReadonlySet<PortfolioTransactionType> = new Set<PortfolioTransactionType>([
  "buy",
  "sell",
  "subscription",
  "redemption",
  "dividend",
  "coupon",
]);
/** The types that change how many units are held. */
export const UNIT_TRANSACTION_TYPES: ReadonlySet<PortfolioTransactionType> = new Set<PortfolioTransactionType>([
  "buy",
  "sell",
  "subscription",
  "redemption",
]);

function validateTransactionWrite(
  value: z.infer<typeof TransactionFieldsSchema>,
  context: z.RefinementCtx,
) {
  const hasInstrument = value.instrumentId !== undefined || value.instrument !== undefined;

  if (value.instrumentId !== undefined && value.instrument !== undefined) {
    context.addIssue({
      code: "custom",
      path: ["instrument"],
      message: "Choose an existing instrument or provide a manual instrument, not both",
    });
  }

  if (INSTRUMENT_TRANSACTION_TYPES.has(value.type) && !hasInstrument) {
    context.addIssue({
      code: "custom",
      path: ["instrumentId"],
      message: "An instrument is required for this transaction type",
    });
  }

  if (UNIT_TRANSACTION_TYPES.has(value.type) && value.quantity === undefined) {
    context.addIssue({ code: "custom", path: ["quantity"], message: "Quantity is required for this transaction type" });
  }

  if (UNIT_TRANSACTION_TYPES.has(value.type) && value.unitPrice === undefined) {
    context.addIssue({ code: "custom", path: ["unitPrice"], message: "Unit price is required for this transaction type" });
  }
}

/** Value of the `Idempotency-Key` header that every mutation requires. */
export const IdempotencyKeySchema = z.uuid();

export const CreatePortfolioTransactionSchema = TransactionFieldsSchema.superRefine(
  validateTransactionWrite,
);

export type CreatePortfolioTransaction = z.infer<
  typeof CreatePortfolioTransactionSchema
>;

export const ReplacePortfolioTransactionSchema = TransactionFieldsSchema.superRefine(
  validateTransactionWrite,
);

export type ReplacePortfolioTransaction = z.infer<
  typeof ReplacePortfolioTransactionSchema
>;

export const PortfolioTransactionParamsSchema = z.strictObject({
  transactionId: z.uuid(),
});

export const PortfolioTransactionQuerySchema = CursorPaginationQuerySchema.extend({
  /** One type, or the parameter repeated for several. */
  type: z.preprocess(
    (value) => typeof value === "string" ? [value] : value,
    z.array(PortfolioTransactionTypeSchema).min(1).max(PortfolioTransactionTypeSchema.options.length),
  ).optional(),
  instrumentId: z.uuid().optional(),
  /** Only what is linked to this goal. */
  goalId: z.uuid().optional(),
  /** Only what follows this recommendation. */
  recommendationId: z.uuid().optional(),
  /** First and last day, both included, as dates in Jakarta. */
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  status: z.enum(["active", "voided", "all"]).default("active"),
  /** Part of the notes, in any letter case. */
  search: z.string().trim().min(1).max(100).optional(),
}).refine(({ from, to }) => from === undefined || to === undefined || from <= to, {
  path: ["to"],
  message: "Tanggal akhir tidak boleh sebelum tanggal awal",
});

export type PortfolioTransactionQuery = z.infer<typeof PortfolioTransactionQuerySchema>;

export const PortfolioTransactionSchema = z.strictObject({
  id: z.uuid(),
  type: PortfolioTransactionTypeSchema,
  instrument: PortfolioInstrumentSchema.nullable(),
  goalId: z.uuid().nullable(),
  recommendationId: z.uuid().nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  quantity: z.string().nullable(),
  unitPrice: z.string().nullable(),
  grossAmount: z.string(),
  feeAmount: z.string(),
  taxAmount: z.string(),
  cashAmount: z.string(),
  occurredAt: z.iso.datetime({ offset: true }),
  notes: z.string().nullable(),
  /** Matches the `ETag`; send it as `If-Match` to avoid overwriting a newer change. */
  version: z.number().int().positive(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  voidedAt: z.iso.datetime({ offset: true }).nullable(),
});

export type PortfolioTransaction = z.infer<typeof PortfolioTransactionSchema>;

export const PortfolioTransactionPageSchema = createCursorPageSchema(PortfolioTransactionSchema);

export const PortfolioTransactionDetailSchema = PortfolioTransactionSchema.extend({
  /** What happened to the entry, oldest first. */
  history: z.array(z.strictObject({
    action: z.enum(["created", "corrected", "voided"]),
    actor: z.enum(["user", "system", "worker", "provider"]),
    occurredAt: z.iso.datetime({ offset: true }),
  })),
});

export type PortfolioTransactionDetail = z.infer<typeof PortfolioTransactionDetailSchema>;

export const PortfolioHoldingSchema = z.strictObject({
  instrument: PortfolioInstrumentSchema,
  quantity: z.string(),
  costBasis: z.string(),
  averageUnitCost: z.string().nullable(),
  latestUnitPrice: z.string(),
  currentValue: z.string(),
  unrealizedPnl: z.string(),
  realizedPnl: z.string(),
  allocationPercent: z.string(),
  /** When `latestUnitPrice` applied: a market price, or the transaction it was taken from. */
  priceAsOf: z.iso.datetime({ offset: true }).nullable(),
  /** Where the market price comes from. Null when the last transaction's price stands in for it. */
  priceSource: z.string().nullable(),
  priceQuality: z.enum(["valid", "warning", "stale", "unavailable"]),
  /** Day on which the bond was repaid. It then counts at its principal until its redemption is recorded. */
  maturedOn: z.iso.date().nullable(),
});

export type PortfolioHolding = z.infer<typeof PortfolioHoldingSchema>;

export const PortfolioAllocationSchema = z.strictObject({
  assetClass: AssetClassSchema,
  value: z.string(),
  percent: z.string(),
});

export const PortfolioSummaryQuerySchema = z.strictObject({
  /** A moment in the past; leave it out for the current state. */
  asOf: z.iso.datetime({ offset: true }).optional(),
});

export type PortfolioSummaryQuery = z.infer<typeof PortfolioSummaryQuerySchema>;

/** Income is before fees and taxes, which are totals of their own. */
export const IncomeAndCostsSchema = z.strictObject({
  dividends: z.string(),
  coupons: z.string(),
  fees: z.string(),
  taxes: z.string(),
});

export type IncomeAndCosts = z.infer<typeof IncomeAndCostsSchema>;

export const PortfolioSummarySchema = z.strictObject({
  currency: z.string().regex(/^[A-Z]{3}$/),
  asOf: z.iso.datetime({ offset: true }),
  totalValue: z.string(),
  investedAmount: z.string(),
  cashBalance: z.string(),
  unrealizedPnl: z.string(),
  realizedPnl: z.string(),
  transactionCount: z.number().int().nonnegative(),
  holdings: z.array(PortfolioHoldingSchema),
  allocation: z.array(PortfolioAllocationSchema),
  incomeAndCosts: IncomeAndCostsSchema.extend({
    /** Also instruments that were sold. Entries without one only count above. */
    byInstrument: z.array(IncomeAndCostsSchema.extend({ instrument: PortfolioInstrumentSchema })),
  }),
  /**
   * Set when more was spent than the ledger has deposits for, now or earlier.
   * The cash balance and total value are then too low.
   */
  cashIncomplete: z.strictObject({
    /** The least that is missing. */
    missingAmount: z.string(),
    /** First day it was missing, as a date in Jakarta. */
    since: z.iso.date(),
  }).nullable(),
  /**
   * Compares the allocation with the targets of the active goals. Null without
   * such a goal, without a value to compare, and for a moment in the past.
   */
  allocationDrift: z.strictObject({
    goalCount: z.number().int().positive(),
    /** Largest difference in percentage points, in either direction. */
    maxDriftPercent: z.string(),
    /** In percentage points. Up to here, a difference is normal. */
    limitPercent: z.string(),
    isOverLimit: z.boolean(),
    /** Largest difference first. Positive means more than the target. */
    items: z.array(z.strictObject({
      assetClass: AssetClassSchema,
      percent: z.string(),
      targetPercent: z.string(),
      driftPercent: z.string(),
      driftAmount: z.string(),
    })),
  }).nullable(),
});

export type PortfolioSummary = z.infer<typeof PortfolioSummarySchema>;

export const CreateFinancialBaselineSchema = z.strictObject({
  currency: z.literal("IDR").default("IDR"),
  monthlyIncome: MoneyAmountSchema,
  monthlyExpenses: MoneyAmountSchema,
  totalDebt: MoneyAmountSchema,
  emergencyFundCurrent: MoneyAmountSchema,
  /** Leave it out to use three months of expenses. */
  emergencyFundTarget: MoneyAmountSchema.optional(),
  /** What can be invested each month. */
  investableBudget: MoneyAmountSchema,
  /** For expenses that are coming up, on top of the emergency fund. */
  liquidityNeed: MoneyAmountSchema.default("0"),
  /** After the previous version's and not in the future. Leave it out for now. */
  effectiveFrom: z.iso.datetime({ offset: true }).optional(),
});

export type CreateFinancialBaseline = z.infer<typeof CreateFinancialBaselineSchema>;

const leftEmpty = z.literal("").transform(() => undefined);
const FilledMoneySchema = z.string().min(1, "Isi nominalnya, atau 0 kalau tidak ada.").pipe(MoneyAmountSchema);

/** The form for the request above. A field that was left empty is not the same as 0. */
export const FinancialBaselineFormSchema = z.strictObject({
  monthlyIncome: FilledMoneySchema,
  monthlyExpenses: FilledMoneySchema,
  totalDebt: FilledMoneySchema,
  emergencyFundCurrent: FilledMoneySchema,
  emergencyFundTarget: leftEmpty.or(MoneyAmountSchema),
  investableBudget: FilledMoneySchema,
  liquidityNeed: leftEmpty.or(MoneyAmountSchema),
  /** A day in Jakarta. */
  effectiveFrom: leftEmpty.or(z.iso.date()),
});

export type FinancialBaselineForm = z.input<typeof FinancialBaselineFormSchema>;

/** Something to reconsider. Unlike a validation error, it does not stop anything. */
export const FinancialBaselineWarningSchema = z.strictObject({
  code: z.enum(["BUDGET_EXCEEDS_SURPLUS"]),
  field: z.enum(["investableBudget"]),
  message: z.string().min(1),
});

/** One version. Its content never changes; a newer version only closes it. */
export const FinancialBaselineSchema = z.strictObject({
  id: z.uuid(),
  version: z.number().int().positive(),
  currency: z.literal("IDR"),
  monthlyIncome: z.string(),
  monthlyExpenses: z.string(),
  totalDebt: z.string(),
  emergencyFundCurrent: z.string(),
  emergencyFundTarget: z.string(),
  /** The target was calculated because none was given. */
  emergencyFundTargetIsDefault: z.boolean(),
  investableBudget: z.string(),
  liquidityNeed: z.string(),
  effectiveFrom: z.iso.datetime({ offset: true }),
  /** Null for the current version. */
  effectiveTo: z.iso.datetime({ offset: true }).nullable(),
  recordedAt: z.iso.datetime({ offset: true }),
  warnings: z.array(FinancialBaselineWarningSchema),
});

export type FinancialBaseline = z.infer<typeof FinancialBaselineSchema>;

export const FinancialBaselinePageSchema = createCursorPageSchema(FinancialBaselineSchema);

export const RiskDimensionSchema = z.enum([
  "capacity",
  "willingness",
  "lossTolerance",
  "knowledge",
  "horizon",
]);

export type RiskDimension = z.infer<typeof RiskDimensionSchema>;

const RiskKeySchema = z.string().min(1).max(64);

export const RiskQuestionnaireSchema = z.strictObject({
  /** Send it back with the answers. */
  version: z.string().min(1).max(32),
  questions: z.array(z.strictObject({
    id: RiskKeySchema,
    dimension: RiskDimensionSchema,
    prompt: z.string().min(1),
    options: z.array(z.strictObject({
      id: RiskKeySchema,
      label: z.string().min(1),
      /** The loss that this option accepts, for an example in Rupiah. */
      lossPercent: z.number().int().min(0).max(100).nullable(),
    })).min(2),
  })).min(1),
});

export type RiskQuestionnaire = z.infer<typeof RiskQuestionnaireSchema>;

/** Only the answers count. Other fields, such as scores, are ignored. */
export const CreateRiskAssessmentSchema = z.object({
  questionnaireVersion: z.string().min(1).max(32),
  /** Chosen option ID per question ID; every question needs one. */
  answers: z.record(RiskKeySchema, RiskKeySchema),
});

export type CreateRiskAssessment = z.infer<typeof CreateRiskAssessmentSchema>;

const RiskScoreSchema = z.number().int().min(0).max(100);

/** One version. Its content never changes; a newer version only closes it. */
export const RiskAssessmentSchema = z.strictObject({
  id: z.uuid(),
  version: z.number().int().positive(),
  questionnaireVersion: z.string(),
  scores: z.strictObject({
    capacity: RiskScoreSchema,
    willingness: RiskScoreSchema,
    lossTolerance: RiskScoreSchema,
    knowledge: RiskScoreSchema,
    horizon: RiskScoreSchema,
  }),
  /** The lower one of capacity and willingness. */
  riskLimitScore: RiskScoreSchema,
  /** Highest instrument risk level that fits the limit. */
  maxInstrumentRiskLevel: z.number().int().min(1).max(7),
  answers: z.record(z.string(), z.string()),
  effectiveFrom: z.iso.datetime({ offset: true }),
  /** Null for the current version. */
  effectiveTo: z.iso.datetime({ offset: true }).nullable(),
  recordedAt: z.iso.datetime({ offset: true }),
  /** Why to assess again. Always empty for a version that was replaced. */
  reassessmentReasons: z.array(z.enum(["OLDER_THAN_12_MONTHS", "BASELINE_CHANGED"])),
});

export type RiskAssessment = z.infer<typeof RiskAssessmentSchema>;

export const RiskAssessmentPageSchema = createCursorPageSchema(RiskAssessmentSchema);

/** Percentage with at most two decimals, such as "12.5". */
const PercentSchema = z.string().regex(/^(?:0|[1-9]\d{0,2})(?:\.\d{1,2})?$/, "Use a percentage such as 12.5");

function hundredths(percent: string): number {
  const [whole = "0", fraction = ""] = percent.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

/** Share per asset class; together exactly 100%. */
export const TargetAllocationSchema = z.partialRecord(AssetClassSchema, PercentSchema)
  .superRefine((allocation, context) => {
    const total = Object.values(allocation).reduce((sum, share) => sum + hundredths(share), 0);
    if (total !== 10_000) {
      context.addIssue({
        code: "custom",
        message: `Jumlah target alokasi harus 100%, sekarang ${String(total / 100).replace(".", ",")}%.`,
      });
    }
  });

export type TargetAllocation = z.infer<typeof TargetAllocationSchema>;

export const GoalStatusSchema = z.enum(["active", "paused", "completed", "archived"]);

export type GoalStatus = z.infer<typeof GoalStatusSchema>;

const GoalFieldsSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  targetAmount: MoneyAmountSchema.refine((amount) => /[1-9]/.test(amount), "Target harus lebih dari 0."),
  /** Calendar date in Jakarta. A new date must be after today. */
  targetDate: z.iso.date(),
  /** 1 is the most important. */
  priority: z.number().int().min(1).max(5),
  /** Part of the target that must stay easy to withdraw. */
  liquidityNeed: MoneyAmountSchema.default("0"),
  targetAllocation: TargetAllocationSchema,
});

export const CreateGoalSchema = GoalFieldsSchema;

export type CreateGoal = z.infer<typeof CreateGoalSchema>;

/** Archiving is a separate request; replacing an archived goal restores it. */
export const ReplaceGoalSchema = GoalFieldsSchema.extend({
  status: GoalStatusSchema.exclude(["archived"]),
});

export type ReplaceGoal = z.infer<typeof ReplaceGoalSchema>;

const ShareInputSchema = z.string()
  .transform((text) => text.trim().replace(",", "."))
  .refine((text) => text === "" || PercentSchema.safeParse(text).success, "Isi persentase seperti 12,5.");

/** The form for the requests above. A share that was left empty is not part of the allocation. */
export const GoalFormSchema = z.strictObject({
  name: z.string().trim().min(1, "Beri nama untuk tujuan ini.").max(80, "Paling panjang 80 karakter."),
  targetAmount: z.string().min(1, "Isi nominal targetnya.").pipe(GoalFieldsSchema.shape.targetAmount),
  targetDate: z.string().min(1, "Isi tanggal targetnya.").pipe(z.iso.date()),
  priority: GoalFieldsSchema.shape.priority,
  liquidityNeed: leftEmpty.or(MoneyAmountSchema),
  targetAllocation: z.record(AssetClassSchema, ShareInputSchema)
    .transform((shares) => Object.fromEntries(Object.entries(shares).filter(([, share]) => share !== "")))
    .pipe(TargetAllocationSchema),
});

export type GoalForm = z.input<typeof GoalFormSchema>;

export const GoalParamsSchema = z.strictObject({ goalId: z.uuid() });

export const GoalListQuerySchema = CursorPaginationQuerySchema.extend({
  /** Without it, the list has every goal that is not archived. */
  status: GoalStatusSchema.optional(),
});

export type GoalListQuery = z.infer<typeof GoalListQuerySchema>;

export const GoalWarningSchema = z.strictObject({
  code: z.enum(["HORIZON_TOO_SHORT", "RISK_ABOVE_LIMIT", "RISK_NOT_ASSESSED"]),
  assetClass: AssetClassSchema.nullable(),
  message: z.string().min(1),
});

export type GoalWarning = z.infer<typeof GoalWarningSchema>;

/** Nominal yearly return, compounded monthly. An assumption, not a forecast. */
const GoalAssumptionsSchema = z.strictObject({ annualReturnPercent: PercentSchema });

export const GoalSchema = z.strictObject({
  id: z.uuid(),
  version: z.number().int().positive(),
  name: z.string(),
  currency: z.literal("IDR"),
  targetAmount: z.string(),
  targetDate: z.iso.date(),
  priority: z.number().int().min(1).max(5),
  liquidityNeed: z.string(),
  targetAllocation: z.partialRecord(AssetClassSchema, PercentSchema),
  status: GoalStatusSchema,
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  archivedAt: z.iso.datetime({ offset: true }).nullable(),
  progress: z.strictObject({
    /** Cash of the goal plus what its units cost; unrealized gains are left out. */
    fundedAmount: z.string(),
    remainingAmount: z.string(),
    /** Rounded down; can exceed 100. */
    percent: z.string(),
    reached: z.boolean(),
  }),
  plan: z.strictObject({
    /** Full months from today; 0 when less than a month is left. */
    monthsRemaining: z.number().int().min(0),
    overdue: z.boolean(),
    /** Null while the goal is overdue: it needs another date first. */
    requiredMonthlyContribution: z.string().nullable(),
    assumptions: GoalAssumptionsSchema,
  }),
  warnings: z.array(GoalWarningSchema),
});

export type Goal = z.infer<typeof GoalSchema>;

export const GoalPageSchema = createCursorPageSchema(GoalSchema);

/** What to change for the calculation; everything else is taken from the goal. */
export const GoalProjectionRequestSchema = z.strictObject({
  /** Defaults to the contribution that the target requires. */
  monthlyContribution: MoneyAmountSchema.optional(),
  targetDate: z.iso.date().optional(),
  annualReturnPercent: PercentSchema
    .refine((percent) => hundredths(percent) <= 2_000, "Asumsi hasil paling tinggi 20% per tahun.")
    .default("0"),
});

export type GoalProjectionRequest = z.infer<typeof GoalProjectionRequestSchema>;

export const GoalProjectionSchema = z.strictObject({
  targetDate: z.iso.date(),
  monthsRemaining: z.number().int().min(0),
  monthlyContribution: z.string(),
  assumptions: GoalAssumptionsSchema,
  targetAmount: z.string(),
  fundedAmount: z.string(),
  requiredMonthlyContribution: z.string(),
  projectedAmount: z.string(),
  shortfallAmount: z.string(),
  reachesTarget: z.boolean(),
  /** With this contribution; null when it takes more than 100 years. */
  estimatedCompletionDate: z.iso.date().nullable(),
  warnings: z.array(GoalWarningSchema),
});

export type GoalProjection = z.infer<typeof GoalProjectionSchema>;

export const ConsentTypeSchema = z.enum([
  "privacy_notice",
  "disclaimer",
  "ai_processing",
  "ai_journal_processing",
]);

export type ConsentType = z.infer<typeof ConsentTypeSchema>;

export const ConsentSchema = z.strictObject({
  type: ConsentTypeSchema,
  /** Who receives the data; only for the AI consents. */
  provider: z.string().nullable(),
  /** Only `granted` counts. `outdated`: the text changed since. */
  status: z.enum(["not_given", "granted", "outdated", "withdrawn"]),
  documentVersion: z.string().nullable(),
  recordedAt: z.iso.datetime({ offset: true }).nullable(),
});

export type Consent = z.infer<typeof ConsentSchema>;

/** `name`, or `name:address` for a server that the user runs or chose. */
export const AiProviderIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}(:[a-z0-9][a-z0-9.-]{0,199})?$/, "Use a provider ID such as my-provider");

/** Somebody who receives data when AI is used. */
export const AiRecipientSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  /** What to know before agreeing, when it differs from what the privacy notice says. */
  notice: z.string().min(1).nullable(),
});
export type AiRecipient = z.infer<typeof AiRecipientSchema>;

/** One of the models in `GET /v1/ai/models`. */
export const AiModelChoiceSchema = z.strictObject({ provider: AiProviderIdSchema, id: z.string().regex(/^[\w.:/@-]{1,120}$/, "Use the ID of a model") });
export type AiModelChoice = z.infer<typeof AiModelChoiceSchema>;

export const ConsentListSchema = z.strictObject({
  /** Version of the text that applies now; send it back when granting. */
  documentVersions: z.record(ConsentTypeSchema, z.string()),
  /** Who receives the data when AI is used now. Consent for another provider does not cover it. */
  aiProvider: AiRecipientSchema,
  /** The two required consents, then every AI consent that was ever given. */
  items: z.array(ConsentSchema),
});

export type ConsentList = z.infer<typeof ConsentListSchema>;

const ConsentTargetSchema = z.strictObject({
  type: ConsentTypeSchema,
  /** Required for the AI consents, not allowed for the others. */
  provider: AiProviderIdSchema.optional(),
});

export const RecordConsentSchema = z.discriminatedUnion("granted", [
  ConsentTargetSchema.extend({
    granted: z.literal(true),
    /** The version that the user has read. */
    documentVersion: z.string().min(1).max(20),
  }),
  ConsentTargetSchema.extend({ granted: z.literal(false) }),
]).superRefine(({ type, provider }, context) => {
  const needsProvider = type === "ai_processing" || type === "ai_journal_processing";
  if (needsProvider === (provider !== undefined)) return;
  context.addIssue({
    code: "custom",
    path: ["provider"],
    message: needsProvider ? "Pilih penyedia AI." : "Persetujuan ini tidak memakai penyedia AI.",
  });
});

export type RecordConsent = z.infer<typeof RecordConsentSchema>;

const mustAgree = (message: string) => z.boolean().refine((agreed) => agreed, message);

/** The consent form: both texts are required, AI is a choice of its own. */
export const ConsentFormSchema = z.strictObject({
  privacy_notice: mustAgree("Setujui pemberitahuan privasi untuk melanjutkan."),
  disclaimer: mustAgree("Setujui batasan Iuno untuk melanjutkan."),
  ai_processing: z.boolean(),
});

export type ConsentForm = z.infer<typeof ConsentFormSchema>;

const PortfolioShareSchema = PercentSchema
  .refine((percent) => hundredths(percent) <= 10_000, "Isi persentase dari 0 sampai 100.");

const ShareFieldSchema = z.string()
  .min(1, "Isi persentasenya, atau 0 kalau tidak boleh sama sekali.")
  .refine((percent) => Number(percent) <= 100, "Isi persentase dari 0 sampai 100.")
  .pipe(PortfolioShareSchema);

/** The form for the two limits of the settings below. */
export const ExposureLimitsFormSchema = z.strictObject({
  maxAssetClassExposure: z.record(AssetClassSchema.exclude(["cash"]), ShareFieldSchema),
  maxIssuerExposure: ShareFieldSchema,
});

export type ExposureLimitsForm = z.infer<typeof ExposureLimitsFormSchema>;

const retentionDays = (minimum = 1) => z.number().int().min(minimum).max(3_650);

export const BehaviorSignalTypeSchema = z.enum(["fomo", "loss_aversion", "recency_bias", "risk_drift", "budget_drift"]);
export type BehaviorSignalType = z.infer<typeof BehaviorSignalTypeSchema>;

/** What each setting does and its default: `docs/settings.md`. */
export const ReplaceSettingsSchema = z.strictObject({
  maxAssetClassExposure: z.record(AssetClassSchema.exclude(["cash"]), PortfolioShareSchema),
  maxIssuerExposure: PortfolioShareSchema,
  excludedInstrumentIds: z.array(z.uuid()).max(200),
  excludedIssuers: z.array(z.string().trim().min(1).max(120)).max(200),
  cashBuffer: MoneyAmountSchema,
  /** Off means that no model is asked anything, whatever the consents say. */
  aiEnabled: z.boolean(),
  /** Null for the default of the server. */
  aiModel: AiModelChoiceSchema.nullable(),
  /** Asked when the first one is out of order. Null for none, so nothing goes to another provider by itself. */
  aiBackupModel: AiModelChoiceSchema.nullable(),
  monthlyAiBudget: MoneyAmountSchema
    .refine((amount) => Number(amount) <= 1_000_000, "Budget AI paling tinggi Rp1.000.000 per bulan."),
  retentionDays: z.strictObject({
    assistantConversations: retentionDays(),
    deletedJournals: retentionDays(),
    /** The monthly budget is counted from these logs. */
    aiUsageLogs: retentionDays(62),
    exports: retentionDays(),
    syncPayloads: retentionDays(),
  }),
  /** Off means that this pattern is neither looked for nor used. */
  behaviorSignals: z.record(BehaviorSignalTypeSchema, z.boolean()),
});

export type ReplaceSettings = z.infer<typeof ReplaceSettingsSchema>;

export const SettingsSchema = ReplaceSettingsSchema.extend({
  /** 0 while every setting still has its default. */
  version: z.number().int().min(0),
  updatedAt: z.iso.datetime({ offset: true }).nullable(),
});

export type Settings = z.infer<typeof SettingsSchema>;

export const OnboardingStepSchema = z.enum([
  "consent",
  "baseline",
  "risk_profile",
  "goals",
  "portfolio",
  "confirmation",
]);

export const OnboardingSchema = z.strictObject({
  version: z.number().int().min(0),
  status: z.enum(["in_progress", "completed"]),
  /** Where to continue. */
  currentStep: OnboardingStepSchema,
  steps: z.array(z.strictObject({
    id: OnboardingStepSchema,
    optional: z.boolean(),
    status: z.enum(["locked", "open", "done"]),
  })),
  /** What a recommendation with an amount still needs. */
  missing: z.array(z.strictObject({
    field: z.enum(["privacy_notice", "disclaimer", "financial_baseline", "risk_assessment", "active_goal"]),
    step: OnboardingStepSchema,
    message: z.string().min(1),
  })),
  completedAt: z.iso.datetime({ offset: true }).nullable(),
});

export type Onboarding = z.infer<typeof OnboardingSchema>;

export const UpdateOnboardingSchema = z.strictObject({
  currentStep: OnboardingStepSchema.optional(),
  /** Finishes the onboarding; nothing may be missing. */
  completed: z.literal(true).optional(),
}).refine((change) => Object.values(change).some((value) => value !== undefined), "Send currentStep, completed, or both");

export type UpdateOnboarding = z.infer<typeof UpdateOnboardingSchema>;
