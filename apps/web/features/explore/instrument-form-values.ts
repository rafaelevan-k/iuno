import { AssetClassSchema, InstrumentFactSchema, PortfolioInstrumentSchema, type CreateInstrument, type FeeSchedule, type Instrument, type InstrumentFacts, type LiquidityTerms, type UpdateInstrument } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { factApplies } from "@iuno/domain/instruments";
import { MONEY_FRACTION_DIGITS, QUANTITY_FRACTION_DIGITS, UNIT_PRICE_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { z } from "zod";
import { signOf, todayInJakarta } from "@/lib/format";
import { LIQUIDITY_ACCESS } from "./labels";

export const PERCENT_FRACTION_DIGITS = 4;
/** What a select holds while nothing is chosen: it cannot hold an empty text. */
export const UNKNOWN = "unknown";

const HUNDRED = BigInt(100) * BigInt(10) ** BigInt(PERCENT_FRACTION_DIGITS);
const isPercent = (value: string) => value === "" || parseDecimal(value, PERCENT_FRACTION_DIGITS) <= HUNDRED;
const percent = z.string().refine(isPercent, "Persentase paling besar 100.");
const months = (most: number) => z.string().trim().regex(/^\d{0,4}$/, "Isi angka bulat.").refine((value) => Number(value) <= most, `Paling banyak ${most}.`);
const text = (most: number) => z.string().trim().max(most, `Paling panjang ${most} karakter.`);

/** Everything is text as it was typed. Empty means unknown, never zero. */
export const InstrumentFormSchema = z.object({
  assetClass: AssetClassSchema.exclude(["cash"]),
  name: text(160).min(2, "Isi nama instrumennya."),
  symbol: text(32),
  issuerOrManager: text(160).min(2, "Isi penerbit atau manajer investasinya."),
  status: PortfolioInstrumentSchema.shape.status,
  minimumOrder: z.string(),
  lotSize: z.string().refine((value) => value === "" || signOf(value) > 0, "Kelipatannya harus lebih dari nol."),
  buyPercent: percent, buyFixed: z.string(), buyMinimum: z.string(),
  sellPercent: percent, sellFixed: z.string(), sellMinimum: z.string(),
  annualPercent: percent,
  riskLevel: z.string(),
  horizonMonthsMinimum: months(1_200),
  access: z.string(),
  settlementDays: months(60),
  lockUpMonths: months(600),
  liquidityNotes: text(300),
  category: text(120),
  benchmark: text(120),
  couponRate: percent,
  couponsPerYear: z.string(),
  faceValue: z.string().refine((value) => value === "" || signOf(value) > 0, "Pokoknya harus lebih dari nol."),
  maturityDate: z.string(),
  rating: text(32),
  metadataSource: text(300),
  metadataVerifiedOn: z.string(),
}).superRefine((form, context) => {
  const reject = (path: keyof typeof form, message: string) => context.addIssue({ code: "custom", path: [path], message });
  if ([form.buyPercent, form.buyFixed, form.buyMinimum, form.sellPercent, form.sellFixed, form.sellMinimum, form.annualPercent].some((value) => value !== "")) {
    for (const side of ["buyPercent", "sellPercent"] as const) if (form[side] === "") reject(side, "Isi juga persentase ini, atau 0 kalau tidak ada.");
  }
  if (form.access !== UNKNOWN && form.settlementDays === "") reject("settlementDays", "Isi berapa hari kerja sampai uangnya diterima.");
  if (form.access === UNKNOWN && [form.settlementDays, form.lockUpMonths, form.liquidityNotes].some((value) => value !== "")) reject("access", "Pilih kapan bisa dijual.");
  if (factsOf(form).length > 0) {
    if (form.metadataSource.length < 2) reject("metadataSource", "Tulis dari mana data ini, misalnya prospektus atau alamat webnya.");
    if (form.metadataVerifiedOn === "") reject("metadataVerifiedOn", "Isi kapan data ini kamu periksa.");
    else if (form.metadataVerifiedOn > todayInJakarta()) reject("metadataVerifiedOn", "Tanggal ini belum terjadi.");
  }
});

export type InstrumentFormValues = z.infer<typeof InstrumentFormSchema>;

const money = (value: string) => formatDecimal(parseDecimal(value || "0", MONEY_FRACTION_DIGITS), MONEY_FRACTION_DIGITS);
const orNull = (value: string) => value === "" ? null : value;
const whole = (value: string) => value === "" ? null : Number(value);

const readFees = (form: InstrumentFormValues): FeeSchedule | null => form.buyPercent === "" || form.sellPercent === "" ? null : {
  buy: { percent: form.buyPercent, fixed: money(form.buyFixed), minimum: money(form.buyMinimum) },
  sell: { percent: form.sellPercent, fixed: money(form.sellFixed), minimum: money(form.sellMinimum) },
  annualPercent: orNull(form.annualPercent),
};

const readLiquidity = (form: InstrumentFormValues): LiquidityTerms | null => form.access === UNKNOWN ? null : {
  access: form.access as LiquidityTerms["access"],
  settlementDays: Number(form.settlementDays),
  lockUpMonths: Number(form.lockUpMonths),
  notes: orNull(form.liquidityNotes),
};

/** All that the form says about this kind of instrument; what is empty is null. */
function readFacts(form: InstrumentFormValues): Partial<InstrumentFacts> {
  const facts: InstrumentFacts = {
    minimumOrder: form.minimumOrder === "" ? null : money(form.minimumOrder),
    lotSize: form.lotSize === "" ? null : formatDecimal(parseDecimal(form.lotSize, QUANTITY_FRACTION_DIGITS), QUANTITY_FRACTION_DIGITS),
    fees: readFees(form),
    riskLevel: form.riskLevel === UNKNOWN ? null : Number(form.riskLevel),
    horizonMonthsMinimum: whole(form.horizonMonthsMinimum),
    liquidity: readLiquidity(form),
    category: orNull(form.category),
    benchmark: orNull(form.benchmark),
    couponRate: orNull(form.couponRate),
    couponsPerYear: form.couponsPerYear === UNKNOWN ? null : Number(form.couponsPerYear) as NonNullable<InstrumentFacts["couponsPerYear"]>,
    faceValue: form.faceValue === "" ? null : formatDecimal(parseDecimal(form.faceValue, UNIT_PRICE_FRACTION_DIGITS), UNIT_PRICE_FRACTION_DIGITS),
    maturityDate: orNull(form.maturityDate),
    rating: orNull(form.rating),
  };
  return Object.fromEntries(InstrumentFactSchema.options.filter((fact) => factApplies(fact, form.assetClass)).map((fact) => [fact, facts[fact]]));
}

const factsOf = (form: InstrumentFormValues) => Object.values(readFacts(form)).filter((value) => value !== null);

const zeroAsEmpty = (value: string | undefined) => value === undefined || signOf(value) === 0 ? "" : value;

export const EMPTY_INSTRUMENT: InstrumentFormValues = {
  assetClass: "money_market_fund", name: "", symbol: "", issuerOrManager: "", status: "active",
  minimumOrder: "", lotSize: "", buyPercent: "", buyFixed: "", buyMinimum: "", sellPercent: "", sellFixed: "", sellMinimum: "", annualPercent: "",
  riskLevel: UNKNOWN, horizonMonthsMinimum: "", access: UNKNOWN, settlementDays: "", lockUpMonths: "", liquidityNotes: "",
  category: "", benchmark: "", couponRate: "", couponsPerYear: UNKNOWN, faceValue: "", maturityDate: "", rating: "", metadataSource: "", metadataVerifiedOn: "",
};

export const toFormValues = (instrument: Instrument): InstrumentFormValues => ({
  assetClass: instrument.assetClass === "cash" ? EMPTY_INSTRUMENT.assetClass : instrument.assetClass,
  name: instrument.name,
  symbol: instrument.symbol ?? "",
  issuerOrManager: instrument.issuerOrManager,
  status: instrument.status,
  minimumOrder: instrument.minimumOrder ?? "",
  lotSize: instrument.lotSize ?? "",
  buyPercent: instrument.fees?.buy.percent ?? "",
  buyFixed: zeroAsEmpty(instrument.fees?.buy.fixed),
  buyMinimum: zeroAsEmpty(instrument.fees?.buy.minimum),
  sellPercent: instrument.fees?.sell.percent ?? "",
  sellFixed: zeroAsEmpty(instrument.fees?.sell.fixed),
  sellMinimum: zeroAsEmpty(instrument.fees?.sell.minimum),
  annualPercent: instrument.fees?.annualPercent ?? "",
  riskLevel: instrument.riskLevel === null ? UNKNOWN : String(instrument.riskLevel),
  horizonMonthsMinimum: instrument.horizonMonthsMinimum === null ? "" : String(instrument.horizonMonthsMinimum),
  access: instrument.liquidity === null || !(instrument.liquidity.access in LIQUIDITY_ACCESS) ? UNKNOWN : instrument.liquidity.access,
  settlementDays: instrument.liquidity === null ? "" : String(instrument.liquidity.settlementDays),
  lockUpMonths: instrument.liquidity === null || instrument.liquidity.lockUpMonths === 0 ? "" : String(instrument.liquidity.lockUpMonths),
  liquidityNotes: instrument.liquidity?.notes ?? "",
  category: instrument.category ?? "",
  benchmark: instrument.benchmark ?? "",
  couponRate: instrument.couponRate ?? "",
  couponsPerYear: instrument.couponsPerYear === null ? UNKNOWN : String(instrument.couponsPerYear),
  faceValue: instrument.faceValue ?? "",
  maturityDate: instrument.maturityDate ?? "",
  rating: instrument.rating ?? "",
  metadataSource: instrument.metadata.source ?? "",
  metadataVerifiedOn: instrument.metadata.verifiedOn ?? "",
});

const sourceOf = (form: InstrumentFormValues) => ({ metadataSource: form.metadataSource, metadataVerifiedOn: form.metadataVerifiedOn });
const identityOf = (form: InstrumentFormValues) => ({ assetClass: form.assetClass, symbol: orNull(form.symbol.toUpperCase()), name: form.name, issuerOrManager: form.issuerOrManager });

export function toCreateRequest(form: InstrumentFormValues): CreateInstrument {
  const facts = Object.fromEntries(Object.entries(readFacts(form)).filter(([, value]) => value !== null));
  return { ...identityOf(form), ...facts, ...(Object.keys(facts).length > 0 ? sourceOf(form) : {}) };
}

const differs = (now: unknown, then: unknown) => JSON.stringify(now) !== JSON.stringify(then);

/** Only what differs from the instrument as it was; null when nothing does. */
export function toChangeRequest(form: InstrumentFormValues, before: InstrumentFormValues): UpdateInstrument | null {
  const then = { ...identityOf(before), status: before.status };
  const change: UpdateInstrument = Object.fromEntries(Object.entries({ ...identityOf(form), status: form.status }).filter(([field, value]) => differs(value, then[field as keyof typeof then])));
  const facts = readFacts(form);
  const isEmpty = factsOf(form).length === 0;
  if (differs(facts, readFacts({ ...before, assetClass: form.assetClass })) || (!isEmpty && differs(sourceOf(form), sourceOf(before)))) {
    // The source and the date are about all facts together, so all of them are sent. Removing the last one is a check too.
    Object.assign(change, facts, isEmpty ? { metadataSource: before.metadataSource, metadataVerifiedOn: todayInJakarta() } : sourceOf(form));
  }
  return Object.keys(change).length === 0 ? null : change;
}
