import { z } from "zod";

import { UnitPriceSchema } from "./schemas.js";

const SourceSchema = z.string().trim().min(2).max(200);
const hasValue = (value: string) => /[1-9]/.test(value);
const UnitsSchema = UnitPriceSchema.refine(hasValue, "Jumlah unit harus lebih dari nol.");

/** Actions that change how many units there are. */
export const UnitActionTypeSchema = z.enum(["stock_split", "reverse_split", "bonus_shares", "unit_distribution"]);
export type UnitActionType = z.infer<typeof UnitActionTypeSchema>;

export const CorporateActionTypeSchema = z.enum([...UnitActionTypeSchema.options, "bond_maturity"]);
export type CorporateActionType = z.infer<typeof CorporateActionTypeSchema>;

/**
 * What becomes of the part of a unit that is left over. `keep` leaves it in the
 * portfolio until its sale is recorded; the others round to whole units.
 */
export const FractionRuleSchema = z.enum(["keep", "down", "up", "nearest"]);
export type FractionRule = z.infer<typeof FractionRuleSchema>;

const common = {
  /** First day in Jakarta that trades in the new units, or on which the bond is repaid. */
  effectiveDate: z.iso.date(),
  source: SourceSchema,
};

/** Compares as text of equal length, because a number would lose digits. */
function isMore(left: string, right: string): boolean {
  const parts = [left, right].map((value) => {
    const [whole = "", fraction = ""] = value.split(".");
    return whole.replace(/^0+/, "").padStart(40, "0") + fraction.padEnd(8, "0");
  }) as [string, string];
  return parts[0] > parts[1];
}

const UnitActionSchema = z.strictObject({
  type: UnitActionTypeSchema,
  /** Every `unitsBefore` units become `unitsAfter`: 1 and 5 for a 1:5 split, 10 and 11 for one bonus share per ten. */
  unitsBefore: UnitsSchema,
  unitsAfter: UnitsSchema,
  fractionRule: FractionRuleSchema.default("keep"),
  ...common,
}).superRefine(({ type, unitsBefore, unitsAfter }, context) => {
  const grows = type !== "reverse_split";
  if (grows ? isMore(unitsAfter, unitsBefore) : isMore(unitsBefore, unitsAfter)) return;
  context.addIssue({
    code: "custom",
    path: ["unitsAfter"],
    message: grows ? "Jumlah unit sesudahnya harus lebih banyak daripada sebelumnya." : "Jumlah unit sesudahnya harus lebih sedikit daripada sebelumnya.",
  });
});

const BondMaturitySchema = z.strictObject({
  type: z.literal("bond_maturity"),
  /** What the issuer repays for one unit, as units are counted in the transactions. */
  principalPerUnit: UnitPriceSchema.refine(hasValue, "Nilai pokok harus lebih dari nol."),
  ...common,
});

export const RecordCorporateActionSchema = z.discriminatedUnion("type", [UnitActionSchema, BondMaturitySchema]);
export type RecordCorporateAction = z.infer<typeof RecordCorporateActionSchema>;

/** One recorded action. It never changes; a wrong one is cancelled and recorded again. */
export const CorporateActionSchema = z.strictObject({
  id: z.uuid(),
  instrumentId: z.uuid(),
  type: CorporateActionTypeSchema,
  effectiveDate: z.iso.date(),
  /** The ratio is null for a maturity. */
  unitsBefore: UnitPriceSchema.nullable(),
  unitsAfter: UnitPriceSchema.nullable(),
  fractionRule: FractionRuleSchema.nullable(),
  /** Only for a maturity. */
  principalPerUnit: UnitPriceSchema.nullable(),
  source: z.string(),
  recordedAt: z.iso.datetime({ offset: true }),
  /** A cancelled action no longer counts anywhere. */
  cancelledAt: z.iso.datetime({ offset: true }).nullable(),
});
export type CorporateAction = z.infer<typeof CorporateActionSchema>;

/** The latest effective date first. */
export const CorporateActionListSchema = z.strictObject({ items: z.array(CorporateActionSchema) });
export type CorporateActionList = z.infer<typeof CorporateActionListSchema>;

export const CorporateActionParamsSchema = z.strictObject({ instrumentId: z.uuid(), actionId: z.uuid() });
