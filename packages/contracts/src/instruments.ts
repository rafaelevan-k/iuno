import { z } from "zod";

import {
  AssetClassSchema,
  createCursorPageSchema,
  CursorPaginationQuerySchema,
  MoneyAmountSchema,
  PortfolioInstrumentSchema,
  QuantityAmountSchema,
  UnitPriceSchema,
} from "./schemas.js";

const PercentSchema = z.string()
  .regex(/^(0|[1-9]\d{0,2})(\.\d{1,4})?$/, "Use a percentage with at most 4 fraction digits")
  .refine((value) => Number(value) <= 100, "A percentage is at most 100");

/** What one order costs: a share of its amount plus a fixed part, but never less than `minimum`. */
export const OrderFeeSchema = z.strictObject({
  percent: PercentSchema,
  fixed: MoneyAmountSchema.default("0"),
  minimum: MoneyAmountSchema.default("0"),
});

export const FeeScheduleSchema = z.strictObject({
  buy: OrderFeeSchema,
  sell: OrderFeeSchema,
  /** Charged inside the price, such as a fund's expense ratio; null when it does not apply. */
  annualPercent: PercentSchema.nullable().default(null),
});

export type FeeSchedule = z.infer<typeof FeeScheduleSchema>;

export const LiquidityTermsSchema = z.strictObject({
  /** `periodic` has its own windows, such as early redemption of retail bonds. */
  access: z.enum(["daily", "periodic", "at_maturity"]),
  /** Working days until the money arrives after a sale. */
  settlementDays: z.number().int().min(0).max(60),
  /** Months after a purchase in which it cannot be sold. */
  lockUpMonths: z.number().int().min(0).max(600).default(0),
  notes: z.string().trim().min(1).max(300).nullable().default(null),
});

export type LiquidityTerms = z.infer<typeof LiquidityTermsSchema>;

const factShape = {
  /** Least amount of money per purchase. */
  minimumOrder: MoneyAmountSchema.nullable(),
  /** Units come in multiples of this. */
  lotSize: QuantityAmountSchema.nullable(),
  fees: FeeScheduleSchema.nullable(),
  /** 1 is the lowest risk and 7 the highest. */
  riskLevel: z.number().int().min(1).max(7).nullable(),
  horizonMonthsMinimum: z.number().int().min(0).max(1_200).nullable(),
  liquidity: LiquidityTermsSchema.nullable(),
  /** Sector of a company, or type of a fund. */
  category: z.string().trim().min(1).max(120).nullable(),
  benchmark: z.string().trim().min(1).max(120).nullable(),
  /** Percent a year. */
  couponRate: PercentSchema.nullable(),
  couponsPerYear: z.literal([1, 2, 4, 12]).nullable(),
  /** Principal of one unit, which is what its price is compared with. */
  faceValue: UnitPriceSchema.refine((value) => /[1-9]/.test(value), "The principal must be more than zero").nullable(),
  maturityDate: z.iso.date().nullable(),
  rating: z.string().trim().min(1).max(32).nullable(),
};

/** What has to be known to judge a purchase. Unknown is null, never zero. */
export const InstrumentFactsSchema = z.strictObject(factShape);
export type InstrumentFacts = z.infer<typeof InstrumentFactsSchema>;

export const InstrumentFactSchema = InstrumentFactsSchema.keyof();
export type InstrumentFact = z.infer<typeof InstrumentFactSchema>;

/** `unverified` means that nobody has checked any of the facts yet. */
export const MetadataStatusSchema = z.enum(["complete", "partial", "unverified"]);
export type MetadataStatus = z.infer<typeof MetadataStatusSchema>;

export const PriceQualitySchema = z.enum(["valid", "warning", "stale", "unavailable"]);
export type PriceQuality = z.infer<typeof PriceQualitySchema>;

export const InstrumentSchema = PortfolioInstrumentSchema.extend({
  ...factShape,
  metadata: z.strictObject({
    status: MetadataStatusSchema,
    /** Facts that this asset class needs and that are still unknown. */
    missing: z.array(InstrumentFactSchema),
    source: z.string().nullable(),
    verifiedOn: z.iso.date().nullable(),
  }),
  price: z.strictObject({
    unitPrice: UnitPriceSchema,
    asOf: z.iso.datetime({ offset: true }),
    source: z.string(),
    quality: PriceQualitySchema.exclude(["unavailable"]),
  }).nullable(),
  /** Least money for one purchase before fees, with the latest price. Null when it cannot be known. */
  minimumPurchase: MoneyAmountSchema.nullable(),
  version: z.number().int().positive(),
  updatedAt: z.iso.datetime({ offset: true }),
});

export type Instrument = z.infer<typeof InstrumentSchema>;

export const InstrumentPageSchema = createCursorPageSchema(InstrumentSchema);
export type InstrumentPage = z.infer<typeof InstrumentPageSchema>;

export const InstrumentSortSchema = z.enum(["name", "minimumPurchase", "riskLevel"]);

const wholeNumber = (minimum: number, maximum: number) => z.coerce.number().int().min(minimum).max(maximum);

/** A limit never matches an instrument for which that value is unknown. */
export const InstrumentListQuerySchema = CursorPaginationQuerySchema.extend({
  search: z.string().trim().min(1).max(100).optional(),
  assetClass: AssetClassSchema.optional(),
  maxMinimumPurchase: MoneyAmountSchema.optional(),
  maxRiskLevel: wholeNumber(1, 7).optional(),
  /** Fits a goal that is this many months away. */
  horizonMonths: wholeNumber(0, 1_200).optional(),
  issuer: z.string().trim().min(1).max(100).optional(),
  status: z.enum(["active", "suspended", "matured", "delisted", "unavailable", "all"]).default("active"),
  metadata: MetadataStatusSchema.optional(),
  priceQuality: PriceQualitySchema.optional(),
  /** Unknown values come last. */
  sort: InstrumentSortSchema.default("name"),
});

export type InstrumentListQuery = z.infer<typeof InstrumentListQuerySchema>;

export const InstrumentParamsSchema = z.strictObject({ instrumentId: z.uuid() });

const identityShape = {
  assetClass: AssetClassSchema.exclude(["cash"]),
  symbol: z.string().trim().min(1).max(32).nullable(),
  name: z.string().trim().min(2).max(160),
  issuerOrManager: z.string().trim().min(2).max(160),
};

const sourceShape = {
  /** Where the facts were read, such as a prospectus or a web address. */
  metadataSource: z.string().trim().min(2).max(300).optional(),
  metadataVerifiedOn: z.iso.date().optional(),
};

const optionalFacts = z.strictObject(factShape).partial().shape;
const FACTS = Object.keys(factShape) as InstrumentFact[];

function requireSource(value: { [Field in InstrumentFact | "metadataSource" | "metadataVerifiedOn"]?: unknown }, context: z.RefinementCtx) {
  const givesFacts = FACTS.some((fact) => value[fact] !== undefined);
  for (const field of ["metadataSource", "metadataVerifiedOn"] as const) {
    if (givesFacts && value[field] === undefined) context.addIssue({ code: "custom", path: [field], message: "Required together with facts about the instrument" });
    if (!givesFacts && value[field] !== undefined) context.addIssue({ code: "custom", path: [field], message: "Give at least one fact that this source is for" });
  }
}

export const CreateInstrumentSchema = z.strictObject({
  ...identityShape,
  symbol: identityShape.symbol.default(null),
  ...optionalFacts,
  ...sourceShape,
}).superRefine(requireSource);

export type CreateInstrument = z.infer<typeof CreateInstrumentSchema>;

/** Only what is given changes; null makes a fact unknown again. */
export const UpdateInstrumentSchema = z.strictObject({
  ...z.strictObject(identityShape).partial().shape,
  status: PortfolioInstrumentSchema.shape.status.optional(),
  ...optionalFacts,
  ...sourceShape,
}).superRefine((value, context) => {
  if (Object.values(value).every((field) => field === undefined)) context.addIssue({ code: "custom", message: "Give at least one field to change" });
  requireSource(value, context);
});

export type UpdateInstrument = z.infer<typeof UpdateInstrumentSchema>;

/** The instrument in the address disappears; its history moves to `intoId`. */
export const MergeInstrumentSchema = z.strictObject({ intoId: z.uuid() });
export type MergeInstrument = z.infer<typeof MergeInstrumentSchema>;

export const InstrumentMergeSchema = z.strictObject({
  instrument: InstrumentSchema,
  movedTransactions: z.number().int().min(0),
});

export type InstrumentMerge = z.infer<typeof InstrumentMergeSchema>;
