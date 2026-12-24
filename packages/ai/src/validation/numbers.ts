import { parseDecimal } from "@iuno/domain/decimal";

/** Prices have 8 digits after the comma, and nothing has more. */
const FRACTION_DIGITS = 8;
export const ONE = 10n ** BigInt(FRACTION_DIGITS);

export type AmountKind =
  | "idr" | "percent" | "percent_per_year" | "percentage_points" | "years" | "months" | "times" | "units" | "lots"
  /** Out of 100, and a risk level out of 7. */
  | "score" | "level"
  /** Without a unit, or of something. */
  | "count"
  /** In a unit that Iuno has no facts in, such as days. */
  | "other";

export type FoundAmount = Readonly<{
  kind: AmountKind;
  /** Without its sign, in hundred-millionths. */
  size: bigint;
  isNegative: boolean;
  /** What the last written digit counts: 0.1 for "18,4%", 1,000 for "Rp200 ribu". */
  step: bigint;
}>;
export type FoundDate = Readonly<{ kind: "date"; year?: string | undefined; month?: string | undefined; day?: string | undefined }>;
/** A number that says too little to be checked, such as "separuh". */
export type FoundPuzzle = Readonly<{ kind: "unreadable" }>;
export type FoundNumber = (FoundAmount | FoundDate | FoundPuzzle) & Readonly<{ text: string; start: number; end: number }>;

const MONTHS = ["jan(?:uari)?", "feb(?:ruari)?", "mar(?:et)?", "apr(?:il)?", "mei", "juni?", "juli?", "ag(?:u(?:stus)?|t)", "sep(?:tember)?", "okt(?:ober)?", "nov(?:ember)?", "des(?:ember)?"];
/** Not the start of a longer word: "3 desa" is not in December. */
const MONTH = `(?:${MONTHS.join("|")})(?!\\p{L})`;
const monthOf = (name: string) => String(MONTHS.findIndex((month) => new RegExp(`^${month}$`, "i").test(name)) + 1).padStart(2, "0");

const DIGITS: Record<string, bigint> = { satu: 1n, dua: 2n, tiga: 3n, empat: 4n, lima: 5n, enam: 6n, tujuh: 7n, delapan: 8n, sembilan: 9n };
const WHOLE: Record<string, bigint> = { sepuluh: 10n, sebelas: 11n, seratus: 100n };
const SCALES: Record<string, bigint> = { ribu: 1_000n, rb: 1_000n, juta: 1_000_000n, jt: 1_000_000n, miliar: 1_000_000_000n, milyar: 1_000_000_000n, triliun: 1_000_000_000_000n };
const SCALED: Record<string, bigint> = { seribu: 1_000n, sejuta: 1_000_000n };
const NUMBER_WORD = `(?:${[...Object.keys(DIGITS), ...Object.keys(WHOLE), ...Object.keys(SCALED), "belas", "puluh", "ratus", "ribu", "juta", "miliar", "milyar", "triliun"].join("|")})(?!\\p{L})`;
const FRACTION = "(?:setengah|separuh|separo|sepertiga|seperempat|seperlima|sepersepuluh|(?:dua|tiga) per(?:tiga|empat|lima))";

const NUMBER = new RegExp([
  `(?<day>\\d{1,2})\\s+(?<month>${MONTH})(?:\\s+(?<year>\\d{4}))?`,
  `(?<onlyMonth>${MONTH})\\s+(?<monthYear>\\d{4})`,
  "(?<iso>\\d{4}-\\d{2}-\\d{2})",
  "(?<slashed>\\d{1,2}[/-]\\d{1,2}[/-]\\d{4})",
  "(?<minus>[-−–]\\s?|minus\\s+)?(?<currency>(?:rp|idr)\\.?\\s?)?(?<innerMinus>[-−])?(?<digits>\\d+(?:[.,]\\d+)*)",
  `(?<fraction>${FRACTION})`,
  `(?<words>${NUMBER_WORD}(?:\\s+${NUMBER_WORD})*)`,
  "(?<one>setahun|sebulan)(?=\\s+(?:terakhir|ke depan|lagi|kemudian))",
].map((part) => `(?:${part})`).join("|"), "giu");
/** Not inside a word or a code such as "FR0098", and not the second half of "2-3". */
const isInsideWord = (text: string, index: number) => /[\p{L}\p{N}_]$/u.test(text.slice(0, index)) || /[\p{L}\p{N}_][-−–]$/u.test(text.slice(0, index));

const SCALE = new RegExp(`^\\s*(${Object.keys(SCALES).join("|")})\\b`, "i");
const UNITS: readonly (readonly [RegExp, AmountKind])[] = [
  [/^\s*poin\s+persen(?:tase)?\b/i, "percentage_points"],
  [/^\s*(?:%|persen\b)\s*(?:(?:per|tiap|setiap)\s+|\/\s*)tahun\b/i, "percent_per_year"],
  [/^\s*(?:%|persen\b)/i, "percent"],
  [/^\s*rupiah\b/i, "idr"],
  [/^\s*(?:poin\s+)?(?:dari|\/)\s*100\b(?![.,]?\d|\s*%)/i, "score"],
  [/^\s*(?:dari|\/)\s*7\b(?![.,]?\d|\s*%)/i, "level"],
  [/^\s*(?:unit|lembar)(?:nya)?\b/i, "units"],
  [/^\s*lot(?:nya)?\b/i, "lots"],
  [/^\s*bulan(?:nya|an)?\b/i, "months"],
  [/^\s*tahun(?:nya|an)?\b/i, "years"],
  [/^\s*kali\b/i, "times"],
  [/^\s*(?:hari|minggu|pekan|kuartal|semester|jam|orang|dolar)(?:nya|an)?\b/i, "other"],
];

/** "1.523,45", but also "1.5", which a model may slip into. */
function readDigits(written: string): { value: string; fractionDigits: number } | null {
  const [, whole, fraction = ""] = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?$/.exec(written) ?? /^(\d+)\.(\d{1,2})$/.exec(written) ?? [];
  if (whole === undefined || fraction.length > FRACTION_DIGITS) return null;
  return { value: `${whole.replaceAll(".", "")}${fraction === "" ? "" : `.${fraction}`}`, fractionDigits: fraction.length };
}

/** "dua puluh lima ribu" is 25,000. */
function readWords(words: string): bigint {
  let [total, group, digit] = [0n, 0n, 0n];
  for (const word of words.toLowerCase().split(/\s+/)) {
    if (word in DIGITS) digit = DIGITS[word]!;
    else if (word in WHOLE) group += WHOLE[word]!;
    else if (word in SCALED) total += SCALED[word]!;
    else if (word === "belas") [group, digit] = [group + 10n + digit, 0n];
    else if (word === "puluh") [group, digit] = [group + digit * 10n, 0n];
    else if (word === "ratus") [group, digit] = [group + digit * 100n, 0n];
    else [total, group, digit] = [total + (group + digit) * SCALES[word]!, 0n, 0n];
  }
  return total + group + digit;
}

function kindBefore(before: string, isYear: boolean): AmountKind | "date" {
  if (/\bskor(?:nya)?(?:\s+(?:sebesar|adalah))?\s*$/i.test(before)) return "score";
  if (/\btingkat(?:\s+risiko)?(?:nya)?(?:\s+adalah)?\s*$/i.test(before)) return "level";
  return isYear && /\b(?:tahun|sejak|hingga|sampai|pada|awal|akhir|pertengahan)\s*$/i.test(before) ? "date" : "count";
}

/** Every number in a sentence, in digits or in words, with its unit. */
export function findNumbers(text: string): FoundNumber[] {
  const found: FoundNumber[] = [];
  const pattern = new RegExp(NUMBER);
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    const { index: start, 0: whole, groups = {} } = match;
    if (isInsideWord(text, start)) continue;
    let end = start + whole.length;
    const add = (what: FoundAmount | FoundDate | FoundPuzzle) => {
      found.push({ ...what, text: text.slice(start, end).trim(), start, end });
      pattern.lastIndex = end;
    };

    if (groups["month"] !== undefined) { add({ kind: "date", year: groups["year"], month: monthOf(groups["month"]), day: groups["day"]!.padStart(2, "0") }); continue; }
    if (groups["onlyMonth"] !== undefined) { add({ kind: "date", year: groups["monthYear"], month: monthOf(groups["onlyMonth"]) }); continue; }
    if (groups["iso"] !== undefined) { const [year, month, day] = groups["iso"].split("-"); add({ kind: "date", year, month, day }); continue; }
    if (groups["slashed"] !== undefined) { const [day, month, year] = groups["slashed"].split(/[/-]/); add({ kind: "date", year, month: month!.padStart(2, "0"), day: day!.padStart(2, "0") }); continue; }
    if (groups["fraction"] !== undefined) { add({ kind: "unreadable" }); continue; }
    if (groups["one"] !== undefined) { add({ kind: groups["one"].toLowerCase() === "setahun" ? "years" : "months", size: ONE, isNegative: false, step: ONE }); continue; }

    const words = groups["words"];
    const digits = words === undefined ? readDigits(groups["digits"]!) : { value: String(readWords(words)), fractionDigits: 0 };
    if (digits === null) { add({ kind: "unreadable" }); continue; }
    let step = ONE / 10n ** BigInt(digits.fractionDigits);
    let size = parseDecimal(digits.value, FRACTION_DIGITS);
    const scale = words === undefined ? SCALE.exec(text.slice(end)) : null;
    if (scale !== null) {
      const factor = SCALES[scale[1]!.toLowerCase()]!;
      [size, step, end] = [size * factor, step * factor, end + scale[0].length];
    }
    const unit = UNITS.map(([unitPattern, kind]) => ({ kind, length: unitPattern.exec(text.slice(end))?.[0].length ?? 0 })).find(({ length }) => length > 0);
    end += unit?.length ?? 0;
    const isNegative = (groups["minus"] ?? groups["innerMinus"]) !== undefined;
    if (groups["currency"] !== undefined) { add({ kind: "idr", size, isNegative, step }); continue; }
    if (unit !== undefined) { add({ kind: unit.kind, size, isNegative, step }); continue; }
    // "Satu perusahaan" and "dua hal" are just words, "lima juta" is an amount.
    if (words !== undefined && size < 1_000n * ONE) continue;
    const kind = kindBefore(text.slice(0, start), /^(?:19|20)\d{2}$/.test(groups["digits"] ?? ""));
    add(kind === "date" ? { kind, year: groups["digits"] } : { kind, size, isNegative, step });
  }
  return found;
}
