import type { AssetClass, CorporateAction, CorporateActionType, FractionRule, Instrument, PortfolioHolding, RecordCorporateAction } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import {
  applyUnitAction,
  averageUnitCost,
  calculateUnitsValue,
  MONEY_FRACTION_DIGITS,
  QUANTITY_FRACTION_DIGITS,
  UNIT_PRICE_FRACTION_DIGITS,
} from "@iuno/domain/portfolio";
import { z } from "zod";
import { isFund } from "@/lib/asset-classes";
import { formatMoney, formatQuantity, fromJakartaInput, signOf } from "@/lib/format";

export const ACTION_LABELS: Record<CorporateActionType, string> = {
  stock_split: "Stock split",
  reverse_split: "Reverse split",
  bonus_shares: "Saham bonus",
  unit_distribution: "Pembagian unit",
  bond_maturity: "Jatuh tempo",
};

export const FRACTION_RULES: Record<FractionRule, string> = {
  keep: "Tetap dihitung sampai penjualannya dicatat",
  down: "Dibulatkan ke bawah",
  up: "Dibulatkan ke atas",
  nearest: "Dibulatkan ke yang terdekat",
};

/** What can happen to an instrument of this class. The API refuses the rest. */
export function actionTypesOf(assetClass: AssetClass): CorporateActionType[] {
  if (assetClass === "equity") return ["stock_split", "reverse_split", "bonus_shares"];
  if (isFund(assetClass)) return ["unit_distribution"];
  return assetClass === "cash" ? [] : ["bond_maturity"];
}

const isPositive = (value: string) => value !== "" && signOf(value) > 0;
const required = "Isi angka lebih dari nol.";
const inUnits = (value: string) => parseDecimal(value, UNIT_PRICE_FRACTION_DIGITS);

/** The names are those of the API, so its errors land on the right field. */
export const ActionFormSchema = z.object({
  type: z.enum(["stock_split", "reverse_split", "bonus_shares", "unit_distribution", "bond_maturity"]),
  effectiveDate: z.string().min(1, "Isi tanggal efektifnya.").refine((date) => date === "" || date >= "1970-01-01", "Periksa lagi tahunnya."),
  unitsBefore: z.string(),
  /** For bonus shares: how many come on top. */
  unitsAfter: z.string(),
  fractionRule: z.enum(["keep", "down", "up", "nearest"]),
  principalPerUnit: z.string(),
  source: z.string().trim().min(2, "Tulis dari mana informasinya, misalnya pengumuman BEI.").max(200, "Paling panjang 200 karakter."),
}).superRefine((values, context) => {
  const report = (path: string, message: string) => context.addIssue({ code: "custom", path: [path], message });
  const { type, unitsBefore, unitsAfter, principalPerUnit } = values;
  if (type === "bond_maturity") {
    if (!isPositive(principalPerUnit)) report("principalPerUnit", required);
    return;
  }
  if (!isPositive(unitsBefore)) report("unitsBefore", required);
  if (!isPositive(unitsAfter)) report("unitsAfter", required);
  else if (isPositive(unitsBefore) && type !== "bonus_shares") {
    const [before, after] = [inUnits(unitsBefore), inUnits(unitsAfter)];
    if (type === "reverse_split" ? after >= before : after <= before) report("unitsAfter", `Harus lebih ${type === "reverse_split" ? "sedikit" : "banyak"} daripada sebelumnya.`);
  }
});
export type ActionFormValues = z.infer<typeof ActionFormSchema>;

export const emptyAction = (instrument: Instrument): ActionFormValues => ({
  type: actionTypesOf(instrument.assetClass)[0] ?? "stock_split",
  effectiveDate: instrument.maturityDate ?? "",
  unitsBefore: "",
  unitsAfter: "",
  fractionRule: "keep",
  principalPerUnit: "",
  source: "",
});

export function toRecordedAction({ type, effectiveDate, unitsBefore, unitsAfter, fractionRule, principalPerUnit, source }: ActionFormValues): RecordCorporateAction {
  if (type === "bond_maturity") return { type, effectiveDate, principalPerUnit, source: source.trim() };
  const after = type === "bonus_shares" ? formatDecimal(inUnits(unitsBefore) + inUnits(unitsAfter), UNIT_PRICE_FRACTION_DIGITS) : unitsAfter;
  return { type, effectiveDate, unitsBefore, unitsAfter: after, fractionRule, source: source.trim() };
}

/** "1 menjadi 5", "1 saham bonus untuk setiap 10 saham", "Rp 1.000.000 per unit". */
export function describeRatio({ type, unitsBefore, unitsAfter, principalPerUnit }: Pick<CorporateAction, "type" | "unitsBefore" | "unitsAfter" | "principalPerUnit">): string {
  if (unitsBefore === null || unitsAfter === null) return `Pokok ${formatMoney(principalPerUnit, { fractionDigits: UNIT_PRICE_FRACTION_DIGITS })} per unit`;
  if (type !== "bonus_shares") return `${formatQuantity(unitsBefore)} unit menjadi ${formatQuantity(unitsAfter)} unit`;
  return `${formatQuantity(formatDecimal(inUnits(unitsAfter) - inUnits(unitsBefore), UNIT_PRICE_FRACTION_DIGITS))} saham bonus untuk setiap ${formatQuantity(unitsBefore)} saham`;
}

/** The last moment before the action, in the time of the API. */
export const momentBefore = (effectiveDate: string) => new Date(Date.parse(fromJakartaInput(`${effectiveDate}T00:00`)) - 1).toISOString();

export type ActionEffect =
  | { kind: "units"; unitsAfter: string; averageBefore: string | null; averageAfter: string }
  | { kind: "repaid"; amount: string };

/** What the action does to a holding, with the calculation that the API uses. */
export function effectOn({ quantity, costBasis, averageUnitCost: averageBefore }: PortfolioHolding, action: RecordCorporateAction): ActionEffect {
  const quantityMicros = parseDecimal(quantity, QUANTITY_FRACTION_DIGITS);
  if (action.type === "bond_maturity") return { kind: "repaid", amount: formatDecimal(calculateUnitsValue(quantityMicros, inUnits(action.principalPerUnit)), MONEY_FRACTION_DIGITS) };
  const after = applyUnitAction(quantityMicros, {
    instrumentId: "",
    effectiveAt: momentBefore(action.effectiveDate),
    unitsBefore: inUnits(action.unitsBefore),
    unitsAfter: inUnits(action.unitsAfter),
    fractionRule: action.fractionRule,
  });
  return {
    kind: "units",
    unitsAfter: formatDecimal(after, QUANTITY_FRACTION_DIGITS),
    averageBefore,
    averageAfter: formatDecimal(averageUnitCost(parseDecimal(costBasis, MONEY_FRACTION_DIGITS), after), UNIT_PRICE_FRACTION_DIGITS),
  };
}
