import { toWords } from "./fields.js";

export type Read<Value> = Readonly<{ value: Value; problem?: never } | { problem: string; value?: never }>;

/** How to read 1.234: a thousand in Indonesia ("id"), and a fraction elsewhere ("en"). */
export const NUMBER_FORMATS = ["id", "en"] as const;
export type NumberFormat = (typeof NUMBER_FORMATS)[number];

export const DATE_FORMATS = ["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

const GROUPING: Readonly<Record<NumberFormat, string>> = { id: ".", en: "," };
const MAX_WHOLE_DIGITS = 15;
const quoted = (text: string) => `"${text.length > 40 ? `${text.slice(0, 40)}…` : text}"`;

/** Splits off the fraction; null when the marks cannot belong to one number. */
function splitNumber(text: string, format: NumberFormat): [whole: string, fraction: string] | null {
  const marks = text.replace(/\d/g, "");
  if (marks === "") return [text, ""];
  const last = marks.at(-1) ?? "";
  const first = marks[0] ?? "";
  const grouped = (value: string, mark: string) =>
    value.split(mark).every((group, index) => index === 0 ? /^\d{1,3}$/.test(group) : /^\d{3}$/.test(group)) ? value.replaceAll(mark, "") : null;

  if (first === last && marks.length > 1) {
    const whole = marks.split("").every((mark) => mark === first) ? grouped(text, first) : null;
    return whole === null ? null : [whole, ""];
  }
  const at = text.lastIndexOf(last);
  const [before, fraction] = [text.slice(0, at), text.slice(at + 1)];
  if (before === "" || fraction === "") return null;
  if (marks.length > 1) {
    const whole = before.includes(last) ? null : grouped(before, first);
    return whole === null ? null : [whole, fraction];
  }
  // Only something like 1.234 can be read in two ways; the chosen format decides.
  const couldBeGrouped = fraction.length === 3 && /^[1-9]\d{0,2}$/.test(before);
  return couldBeGrouped && last === GROUPING[format] ? [before + fraction, ""] : [before, fraction];
}

/** Reads an amount without a sign, as a plain decimal string. */
export function readNumber(text: string, format: NumberFormat, fractionDigits: number): Read<string> {
  const bare = text.replace(/^(?:rp|idr)\.?/i, "").replace(/[\s\u00a0\u202f]/g, "").replace(/[.,]-$/, "");
  if (/^[-(\u2212]|-$/.test(bare)) return { problem: `${quoted(text)} negatif. Tulis tanpa tanda minus; arah uangnya mengikuti jenis transaksi.` };
  const parts = /^[\d.,]+$/.test(bare) ? splitNumber(bare, format) : null;
  if (parts === null) return { problem: `${quoted(text)} tidak terbaca sebagai angka.` };
  const whole = parts[0].replace(/^0+(?=\d)/, "");
  const fraction = parts[1].replace(/0+$/, "");
  if (whole.length > MAX_WHOLE_DIGITS) return { problem: `${quoted(text)} terlalu besar.` };
  if (fraction.length > fractionDigits) return { problem: `${quoted(text)} punya lebih dari ${fractionDigits} angka di belakang koma.` };
  return { value: fraction === "" ? whole : `${whole}.${fraction}` };
}

const MONTHS = ["jan", "feb", "mar", "apr", "mei|may", "jun", "jul", "agu|aug|ags", "sep", "okt|oct", "nov", "des|dec"]
  .map((names) => new RegExp(`^(?:${names})[a-z]*$`, "i"));
const JAKARTA_OFFSET_MINUTES = 7 * 60;
const MINUTE_MS = 60_000;

function readMonth(text: string): number {
  return /^\d{1,2}$/.test(text) ? Number(text) : MONTHS.findIndex((pattern) => pattern.test(text)) + 1;
}

function readOffset(zone: string): number {
  if (zone === "" || /^wib$/i.test(zone)) return JAKARTA_OFFSET_MINUTES;
  if (/^z$/i.test(zone)) return 0;
  const [, sign, hours, minutes] = /^([+-])(\d{2}):?(\d{2})$/.exec(zone) ?? [];
  return (sign === "-" ? -1 : 1) * (Number(hours) * 60 + Number(minutes));
}

export type ReadMoment = Readonly<{ occurredAt: string; hasTime: boolean }>;

/**
 * Reads a date, with a time if there is one, in Jakarta unless it says
 * otherwise. The order of day and month is never guessed.
 */
export function readDate(text: string, format: DateFormat): Read<ReadMoment> {
  const problem = `${quoted(text)} bukan tanggal dengan format ${format}.`;
  const match = /^(\d{1,4}|[a-z]+)[\s/.-]+(\d{1,2}|[a-z]+)[\s/.,-]+(\d{1,4})(?:[\sT,]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2})(?:\.(\d+))?)?\s*(am|pm)?\s*(wib|z|[+-]\d{2}:?\d{2})?)?$/i.exec(text.trim());
  if (match === null) return { problem };
  const [, a = "", b = "", c = "", hourText, minuteText, secondText, fraction = "", half, zone = ""] = match;
  const [year, month, day] = format === "YYYY-MM-DD" ? [a, b, c] : format === "DD/MM/YYYY" ? [c, b, a] : [c, a, b];
  if (!/^\d{1,2}$/.test(day)) return { problem };
  if (/^\d{1,2}$/.test(year)) return { problem: `${quoted(text)} harus memakai tahun empat angka.` };
  if (!/^\d{4}$/.test(year)) return { problem };

  const monthNumber = readMonth(month);
  const midnight = Date.UTC(Number(year), monthNumber - 1, Number(day));
  const date = new Date(midnight);
  if (monthNumber < 1 || monthNumber > 12 || date.getUTCMonth() !== monthNumber - 1 || date.getUTCDate() !== Number(day) || Number(year) < 1900) return { problem };

  let hour = Number(hourText ?? 0);
  if (half !== undefined) {
    if (hour < 1 || hour > 12) return { problem };
    hour = hour % 12 + (/pm/i.test(half) ? 12 : 0);
  }
  const [minute, second] = [Number(minuteText ?? 0), Number(secondText ?? 0)];
  if (hour > 23 || minute > 59 || second > 59) return { problem };
  const moment = midnight + ((hour * 60 + minute - readOffset(zone)) * 60 + second) * 1_000 + Number(fraction.slice(0, 3).padEnd(3, "0"));
  return { value: { occurredAt: new Date(moment).toISOString(), hasTime: hourText !== undefined } };
}

/** The calendar date in Jakarta. */
export const jakartaDayOf = (occurredAt: string): string =>
  new Date(Date.parse(occurredAt) + JAKARTA_OFFSET_MINUTES * MINUTE_MS).toISOString().slice(0, 10);

export type ImportTransactionType =
  | "buy" | "sell" | "subscription" | "redemption" | "dividend" | "coupon"
  | "fee" | "tax" | "cash_deposit" | "cash_withdrawal";
export type ImportAssetClass =
  | "money_market_fund" | "bond_fund" | "equity_fund" | "government_bond" | "corporate_bond" | "equity";

/** The spelling that comes first is the one that Iuno writes. */
const TYPE_NAMES: Readonly<Record<ImportTransactionType, readonly string[]>> = {
  buy: ["beli", "pembelian", "buy", "b", "beli saham obligasi", "beli saham", "beli obligasi"],
  sell: ["jual", "penjualan", "sell", "s", "jual saham obligasi", "jual saham", "jual obligasi"],
  subscription: ["subscription", "subskripsi", "subscribe", "subscription reksa dana", "beli reksa dana", "pembelian reksa dana"],
  redemption: ["redemption", "redeem", "pencairan", "redemption reksa dana", "jual reksa dana", "penjualan reksa dana", "pencairan reksa dana"],
  dividend: ["dividen", "dividend", "dividen tunai", "cash dividend"],
  coupon: ["kupon", "coupon", "kupon obligasi"],
  fee: ["biaya", "fee"],
  tax: ["pajak", "tax"],
  cash_deposit: ["setoran", "setoran kas", "setor", "deposit", "cash deposit"],
  cash_withdrawal: ["penarikan", "penarikan kas", "tarik", "withdrawal", "withdraw", "cash withdrawal"],
};

const ASSET_CLASS_NAMES: Readonly<Record<ImportAssetClass, readonly string[]>> = {
  money_market_fund: ["reksa dana pasar uang", "pasar uang", "rdpu", "money market fund", "money market"],
  bond_fund: ["reksa dana obligasi", "reksa dana pendapatan tetap", "pendapatan tetap", "rdpt", "bond fund", "fixed income fund"],
  equity_fund: ["reksa dana saham", "rds", "equity fund", "stock fund"],
  government_bond: ["obligasi negara", "obligasi pemerintah", "sbn", "government bond"],
  corporate_bond: ["obligasi korporasi", "corporate bond"],
  equity: ["saham", "equity", "stock"],
};

function createReader<Name extends string>(names: Readonly<Record<Name, readonly string[]>>, what: string, examples: string) {
  const byName = new Map(Object.entries<readonly string[]>(names).flatMap(([name, spellings]) =>
    spellings.map((spelling) => [spelling, name as Name] as const)));
  return (text: string): Read<Name> => {
    const value = byName.get(toWords(text));
    return value === undefined ? { problem: `${quoted(text)} bukan ${what} yang dikenal. Pakai ${examples}.` } : { value };
  };
}

const written = <Name extends string>(names: Readonly<Record<Name, readonly string[]>>, name: Name) => {
  const [first = ""] = names[name];
  return first.charAt(0).toUpperCase() + first.slice(1);
};
export const writeTransactionType = (type: ImportTransactionType): string => written(TYPE_NAMES, type);
export const writeAssetClass = (assetClass: ImportAssetClass): string => written(ASSET_CLASS_NAMES, assetClass);

export const readTransactionType = createReader(TYPE_NAMES, "jenis transaksi",
  "Beli, Jual, Dividen, Kupon, Biaya, Pajak, Setoran, atau Penarikan");
export const readAssetClass = createReader(ASSET_CLASS_NAMES, "kelas aset",
  "Saham, Obligasi negara, Obligasi korporasi, Reksa dana pasar uang, Reksa dana obligasi, atau Reksa dana saham");
