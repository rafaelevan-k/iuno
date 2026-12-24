import type { RecommendationFact } from "@iuno/contracts";
import { parseDecimal } from "@iuno/domain/decimal";

import type { DescribedUnit } from "../describe.js";
import { findNumbers, ONE, type AmountKind, type FoundAmount, type FoundDate } from "./numbers.js";

/** A number that Iuno knows, and what it is about. */
export type Known = Readonly<{
  /** Negative ones keep their sign. */
  amount: FoundAmount | FoundDate;
  /** The instrument or goal that it is about; null when that does not matter. */
  about: string | null;
  /** It rises or falls. For the others the sign says nothing that a sentence could get wrong. */
  isReturn: boolean;
}>;

const KINDS: Record<Exclude<NonNullable<DescribedUnit>, "date">, AmountKind> = {
  idr: "idr", percent: "percent", percent_per_year: "percent_per_year", percentage_points: "percentage_points", years: "years", times: "times", months: "months", level: "level", units: "units", lots: "lots",
};

/*
 * How far a written number may be from the value behind it. It always has to be
 * the value rounded to the digits that are written, and on top of that it may
 * not differ by more than this: "18,4%" can stand for 18.4321%, "18%" cannot.
 */
const HUNDREDTHS = ONE / 100n;
const largestError = (kind: AmountKind, size: bigint): bigint => {
  switch (kind) {
    // Half a percent of the amount itself: "Rp1,52 juta" for Rp1.523.456.
    case "idr": case "units": return size / 200n;
    case "percent": case "percent_per_year": case "percentage_points": case "years": case "times": case "score": return 5n * HUNDREDTHS;
    case "months": case "lots": case "level": case "count": case "other": return 0n;
  }
};
const smaller = (left: bigint, right: bigint) => left < right ? left : right;
const distance = (left: bigint, right: bigint) => left < right ? right - left : left - right;
const isRounded = ({ size, step }: FoundAmount, exact: bigint, kind: AmountKind) => distance(size, exact) <= smaller(step / 2n, largestError(kind, exact));

function isSameDate(found: FoundDate, known: FoundDate) {
  return (["year", "month", "day"] as const).every((part) => found[part] === undefined || found[part] === known[part]);
}

export type Match = "same" | "other_unit" | "none";
export function compare(found: FoundAmount | FoundDate, { amount }: Known): Match {
  if (found.kind === "date" || amount.kind === "date") return found.kind === "date" && amount.kind === "date" && isSameDate(found, amount) ? "same" : "none";
  // A year is twelve months, and nobody has to say that a cost is per year.
  if (found.kind === "years" && amount.kind === "months") return found.size * 12n === amount.size ? "same" : "none";
  if (found.kind === "months" && amount.kind === "years") return found.size === amount.size * 12n ? "same" : "none";
  const isSameKind = found.kind === amount.kind || (found.kind === "percent" && amount.kind === "percent_per_year")
    // Scores and levels have no unit of their own.
    || (found.kind === "count" && (amount.kind === "score" || amount.kind === "level"));
  if (!isRounded(found, amount.size, amount.kind)) return "none";
  return isSameKind ? "same" : "other_unit";
}

/** Where one part of a sentence ends and another begins. Not the comma in a number. */
const CLAUSE_END = /,(?!\d)|;|\s(?:sedangkan|sementara|tetapi|namun|dan|lalu|tapi)\s/gi;
/** Where the part of a sentence starts and ends that something stands in. */
export function clauseAround(sentence: string, position: number): Readonly<{ start: number; end: number }> {
  let start = 0;
  for (const { index, 0: end } of sentence.matchAll(CLAUSE_END)) {
    if (index >= position) return { start, end: index };
    start = index + end.length;
  }
  return { start, end: sentence.length };
}

const RISE = /\b(?:naik|kenaikan|menaikkan|menguat|tumbuh|untung|keuntungan|meningkat|bertambah|positif|unggul|di atas|lebih tinggi)(?:nya)?\b/i;
const DECLINE = /\b(?:turun|penurunan|menurun|menurunkan|rugi|kerugian|merugi|minus|negatif|menyusut|berkurang|jatuh|merosot|anjlok|terdalam|kalah|tertinggal|di bawah|lebih rendah|lebih kecil|kehilangan)(?:nya)?\b/i;
/** "Naik 18,43%" is not true of a fall of 18.43%. */
export function isWrongWay(found: FoundAmount, { amount, isReturn }: Known, sentence: string, position: number) {
  if (amount.kind === "date" || amount.size === 0n) return false;
  const { start, end } = clauseAround(sentence, position);
  const clause = sentence.slice(start, end);
  if (amount.isNegative) return !found.isNegative && (!DECLINE.test(sentence) || (RISE.test(clause) && !DECLINE.test(clause)));
  // Another part of the sentence may well be about a fall.
  return found.isNegative || (isReturn && DECLINE.test(clause));
}

const toKnown = (amount: Known["amount"], about: string | null = null, isReturn = false): Known => ({ amount, about, isReturn });
/** The numbers in something that Iuno wrote itself. */
export const numbersIn = (words: string | null, about: string | null = null): Known[] =>
  words === null ? [] : findNumbers(words).flatMap((number) => number.kind === "unreadable" ? [] : [toKnown(number, about)]);

/** The value behind a fact, with every digit that is stored. */
export function knownValue({ value, unit }: Readonly<{ value: string; unit: RecommendationFact["unit"] | "units" | "lots" }>, about: string | null, isReturn = false): Known {
  const scaled = parseDecimal(value, 8);
  return toKnown({ kind: unit === null ? "score" : KINDS[unit], size: scaled < 0n ? -scaled : scaled, isNegative: scaled < 0n, step: 1n }, about, isReturn);
}
