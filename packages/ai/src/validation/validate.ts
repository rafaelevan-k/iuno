import type { AssetClass, RecommendationFact } from "@iuno/contracts";
import { parseDecimal } from "@iuno/domain/decimal";

import type { ExplanationContext, ExplanationRefs } from "../explanation/context.js";
import { ASSUMPTIONS, CONFIDENCE_REASONS, REASONS, RISKS, TRIGGERS } from "../explanation/findings.js";
import { ExplanationOutputSchema, type ExplanationOutput } from "../explanation/output.js";
import { findUnknownNames, takeOutNames } from "./names.js";
import { findNumbers, ONE, type AmountKind, type FoundAmount, type FoundDate, type FoundNumber } from "./numbers.js";
import { findForbiddenWording, sentencesOf, type WordingCode } from "./wording.js";

/** Stored with everything that passed. Change it when the same answer gives another result. */
export const VALIDATOR_VERSION = "explanation-validator-v1";

export type ViolationCode =
  /** Not in the shape that was asked for; nothing else is checked then. */
  | "schema"
  /** Not what Iuno decided. */
  | "action_changed" | "confidence_changed" | "allocation_changed"
  /** About something that is not in the data, or silent about something that is. */
  | "unknown_instrument" | "unknown_name" | "unknown_fact" | "unknown_finding" | "missing_finding"
  /** The proof is about something else. */
  | "unrelated_fact"
  /** No fact has this number; or another fact, another unit, another sign, or another instrument does. */
  | "unknown_number" | "uncited_number" | "wrong_unit" | "wrong_direction" | "wrong_subject"
  | WordingCode;

/** For a model that gets a second chance. */
export const VIOLATION_MEANINGS: Readonly<Record<ViolationCode, string>> = {
  schema: "Bentuk jawabannya tidak sesuai skema.",
  action_changed: "\"action\" harus sama dengan di data.",
  confidence_changed: "\"confidence.level\" harus sama dengan di data.",
  allocation_changed: "Alokasi harus sama persis dengan di data: instrumen, \"amount\", dan \"quantity\".",
  unknown_instrument: "Instrumen ini tidak boleh dipakai di sini.",
  unknown_name: "Nama atau aset ini tidak ada di data.",
  unknown_fact: "Fakta ini tidak ada di data.",
  unknown_finding: "Kode ini tidak ada di \"findings\" untuk bagian ini.",
  missing_finding: "Temuan dengan kode ini belum dibahas.",
  unrelated_fact: "Fakta yang disebut tidak berkaitan dengan temuannya.",
  unknown_number: "Angka ini tidak ada di fakta yang disebut pada butir ini.",
  uncited_number: "Angka ini milik fakta yang tidak disebut pada butir ini.",
  wrong_unit: "Angka ini memakai satuan yang salah.",
  wrong_direction: "Arah naik atau turunnya salah atau tidak disebut.",
  wrong_subject: "Angka ini milik instrumen atau kelas aset lain.",
  promise: "Tidak boleh menjanjikan hasil atau keamanan.",
  forecast: "Tidak boleh memperkirakan harga atau hasil.",
  order: "Tidak boleh menyuruh membeli atau menjual.",
  instruction: "Tidak boleh berisi perintah, tautan, atau hal di luar penjelasan.",
  leaked_name: "Kode, \"ref\", nama isian, dan tanda format tidak boleh ditulis di dalam teks.",
};

export type Violation = Readonly<{
  code: ViolationCode;
  /** Where in the answer, such as "reasons.0.text". */
  at: string;
  /** The words of the answer that it is about. Comes from a model, so it does not belong in a log. */
  found: string | null;
}>;

export type Verdict = Readonly<{
  version: string;
  violations: readonly Violation[];
  /** Null as long as there is a violation. */
  output: ExplanationOutput | null;
}>;

type Known = Readonly<{
  /** Negative ones keep their sign. */
  amount: FoundAmount | FoundDate;
  /** The instrument that it is about; null when that does not matter. */
  instrument: string | null;
  type: RecommendationFact["type"] | null;
}>;
type Item = Readonly<{ at: string; text: string; facts: readonly string[]; code?: string }>;

const KINDS: Record<NonNullable<RecommendationFact["unit"]>, AmountKind> = {
  idr: "idr", percent: "percent", percent_per_year: "percent_per_year", percentage_points: "percentage_points", years: "years", times: "times", months: "months", level: "level",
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

type Match = "same" | "other_unit" | "none";
function compare(found: FoundAmount | FoundDate, { amount }: Known): Match {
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
function clauseAround(sentence: string, position: number): string {
  let start = 0;
  for (const { index, 0: end } of sentence.matchAll(CLAUSE_END)) {
    if (index >= position) return sentence.slice(start, index);
    start = index + end.length;
  }
  return sentence.slice(start);
}

const RISE = /\b(?:naik|kenaikan|menguat|tumbuh|untung|keuntungan|meningkat|bertambah|positif|unggul|di atas|lebih tinggi)\b/i;
const DECLINE = /\b(?:turun|penurunan|menurun|rugi|kerugian|merugi|minus|negatif|menyusut|berkurang|jatuh|merosot|anjlok|terdalam|kalah|tertinggal|di bawah|lebih rendah|lebih kecil|kehilangan)\b/i;
/** These rise or fall. For the others the sign says nothing that a sentence could get wrong. */
const isReturn = (type: Known["type"]) => type !== null && /^(?:return|excess_return)_\d/.test(type);
/** "Naik 18,43%" is not true of a fall of 18.43%. */
function isWrongWay(found: FoundAmount, { amount, type }: Known, sentence: string, position: number) {
  if (amount.kind === "date" || amount.size === 0n) return false;
  const clause = clauseAround(sentence, position);
  if (amount.isNegative) return !found.isNegative && (!DECLINE.test(sentence) || (RISE.test(clause) && !DECLINE.test(clause)));
  // Another part of the sentence may well be about a fall.
  return found.isNegative || (isReturn(type) && DECLINE.test(clause));
}

const toKnown = (amount: Known["amount"], instrument: string | null = null, type: Known["type"] = null): Known => ({ amount, instrument, type });
/** The numbers in something that Iuno wrote itself. */
const numbersIn = (words: string | null, instrument: string | null = null): Known[] =>
  words === null ? [] : findNumbers(words).flatMap((number) => number.kind === "unreadable" ? [] : [toKnown(number, instrument)]);

function valueOf({ type, value, unit }: Pick<RecommendationFact, "type" | "value" | "unit">, instrument: string | null): Known {
  const scaled = parseDecimal(value, 8);
  return toKnown({ kind: unit === null ? "score" : KINDS[unit], size: scaled < 0n ? -scaled : scaled, isNegative: scaled < 0n, step: 1n }, instrument, type);
}

/** Numbers that belong to what a fact is, such as the three years of a return over three years. */
function meaningOf(type: RecommendationFact["type"]): Known[] {
  const years = /_(\d)y$/.exec(type)?.[1];
  return [
    ...(years === undefined ? [] : numbersIn(`${years} tahun`)),
    // It says what happens when rates rise by one percentage point.
    ...(type === "rate_rise_effect" ? numbersIn("1 poin persen, 1%") : []),
  ];
}

const CLASS_NAMES: Record<AssetClass, string> = {
  cash: "kas", money_market_fund: "reksa dana pasar uang", bond_fund: "reksa dana obligasi", equity_fund: "reksa dana saham",
  government_bond: "obligasi negara", corporate_bond: "obligasi korporasi", equity: "saham",
};
const CLASS_PATTERN = new RegExp(`\\b(?:${Object.values(CLASS_NAMES).sort((left, right) => right.length - left.length).join("|")})\\b`, "gi");

/** Shares and classes that are listed together have to belong together, in the order in which they are named. */
function findSwappedShares(text: string, numbers: readonly FoundNumber[], targets: ExplanationContext["targetAllocation"]): string[] {
  const shares = numbers.filter(({ kind }) => kind === "percent");
  const classes = [...text.matchAll(CLASS_PATTERN)].map(([name]) => name.toLowerCase());
  if (shares.length !== classes.length) return [];
  return shares.flatMap((share, index) => {
    const target = targets.find(({ assetClass }) => CLASS_NAMES[assetClass] === classes[index]);
    const known = numbersIn(target?.share ?? null);
    return share.kind === "percent" && known.every((amount) => compare(share, amount) !== "same") ? [`${share.text} ${classes[index]}`] : [];
  });
}

const SECTIONS = [["reasons", REASONS], ["risks", RISKS], ["assumptions", ASSUMPTIONS], ["invalidationTriggers", TRIGGERS], ["confidence", CONFIDENCE_REASONS]] as const;

/**
 * Checks an answer against the data that it was given. Pure: the same answer to
 * the same data always gets the same verdict. It finds what does not match, not
 * whether an explanation is a good one.
 */
export function validateExplanation({ context, refs }: Readonly<{ context: ExplanationContext; refs: ExplanationRefs }>, answer: unknown): Verdict {
  const parsed = ExplanationOutputSchema.safeParse(answer);
  if (!parsed.success) {
    const places = [...new Set(parsed.error.issues.map(({ path }) => path.join(".")))];
    return { version: VALIDATOR_VERSION, violations: places.map((at) => ({ code: "schema", at, found: null })), output: null };
  }
  const output = parsed.data;
  const violations: Violation[] = [];
  const report = (code: ViolationCode, at: string, found: string | null = null) => { violations.push({ code, at, found }); };

  const instruments = new Map(context.instruments.map((instrument) => [instrument.ref, instrument]));
  const facts = new Map(context.facts.map((fact) => [fact.ref, fact]));
  const values = new Map([...refs.facts].map(([ref, fact]) => [ref, valueOf(fact, facts.get(ref)?.instrument ?? null)]));
  const names = [
    ...context.instruments.flatMap(({ ref, name, symbol }) => [{ id: ref, name }, ...(symbol === null ? [] : [{ id: ref, name: symbol }])]),
    // Issuers have names as well; asset classes only have codes, which nobody should write.
    ...context.facts.flatMap(({ type, subject }) => subject === null || !type.includes("issuer") ? [] : [{ id: "", name: subject }]),
  ];

  /** What may be said by anybody, whatever it is about. */
  const general = [
    ...numbersIn(context.neededBy.date), ...numbersIn(context.reviewOn),
    ...(context.prices === null ? [] : [context.prices.oldest, context.prices.newest, context.prices.currentUntil].flatMap((date) => numbersIn(date))),
    ...context.targetAllocation.flatMap(({ share }) => numbersIn(share)),
  ];
  function knownTo({ facts: cited, code }: Item, mentioned: ReadonlySet<string>): Known[] {
    const known = cited.flatMap((ref) => facts.get(ref) ?? []);
    const about = new Set([...mentioned, ...known.flatMap(({ instrument }) => instrument ?? [])]);
    const allocations = context.allocations.filter((allocation) => allocation.facts.some((ref) => cited.includes(ref)));
    const meanings: Record<string, string> = { ...REASONS, ...RISKS, ...ASSUMPTIONS, ...TRIGGERS, ...CONFIDENCE_REASONS };
    return [
      ...known.flatMap(({ ref, type, asOf }) => [values.get(ref)!, ...numbersIn(asOf), ...meaningOf(type)]),
      ...allocations.flatMap(({ instrument, quantityInWords, lotsInWords, priceBuffer, limitedBy }) => [
        ...numbersIn(quantityInWords, instrument), ...numbersIn(lotsInWords, instrument), ...numbersIn(priceBuffer, instrument),
        ...(limitedBy === "purchase_count" ? numbersIn("3 pembelian") : []),
      ]),
      ...[...about].flatMap((ref) => { const { maturesOn = null, lockedFor = null } = instruments.get(ref) ?? {}; return [...numbersIn(maturesOn, ref), ...numbersIn(lockedFor, ref)]; }),
      ...numbersIn(code === undefined ? null : meanings[code] ?? null),
      ...general,
    ];
  }

  function checkText(item: Item) {
    const { at, text } = item;
    const { rest, mentions } = takeOutNames(text, names);
    const numbers = findNumbers(rest);
    const withoutNumbers = numbers.reduce((words, { start, end }) => `${words.slice(0, start)}${"•".repeat(end - start)}${words.slice(end)}`, rest);
    for (const name of findUnknownNames(withoutNumbers)) report("unknown_name", at, name);
    for (const { code, found } of findForbiddenWording(rest)) report(code, at, found);

    const mentioned = new Set(mentions.flatMap(({ id }) => id === "" ? [] : [id]));
    const known = knownTo(item, mentioned);
    let offset = 0;
    for (const sentence of sentencesOf(rest)) {
      const start = rest.indexOf(sentence, offset);
      offset = start + sentence.length;
      for (const number of numbers.filter((candidate) => candidate.start >= start && candidate.start < offset)) checkNumber(number, { at, sentence, position: number.start - start, known, mentioned });
    }
    if (item.code === "target_allocation") for (const found of findSwappedShares(rest, numbers, context.targetAllocation)) report("wrong_subject", at, found);
  }

  function checkNumber(number: FoundNumber, { at, sentence, position, known, mentioned }: { at: string; sentence: string; position: number; known: readonly Known[]; mentioned: ReadonlySet<string> }) {
    if (number.kind === "unreadable") return report("unknown_number", at, number.text);
    const matches = known.filter((candidate) => compare(number, candidate) === "same");
    if (matches.length === 0) {
      if (known.some((candidate) => compare(number, candidate) === "other_unit")) return report("wrong_unit", at, number.text);
      return report([...values.values()].some((candidate) => compare(number, candidate) === "same") ? "uncited_number" : "unknown_number", at, number.text);
    }
    // Enough when it is right about one of them.
    const aboutThis = matches.filter(({ instrument }) => instrument === null || mentioned.size === 0 || mentioned.has(instrument));
    if (aboutThis.length === 0) return report("wrong_subject", at, number.text);
    if (number.kind !== "date" && aboutThis.every((candidate) => isWrongWay(number, candidate, sentence, position))) report("wrong_direction", at, number.text);
  }

  function checkRefs({ at, facts: cited }: Pick<Item, "at" | "facts">, related: readonly string[]) {
    for (const ref of cited) if (!facts.has(ref)) report("unknown_fact", at, ref);
    if (cited.length > 0 && related.length > 0 && !cited.some((ref) => related.includes(ref))) report("unrelated_fact", at, cited.join(", "));
  }

  if (output.action !== context.action) report("action_changed", "action", output.action);
  if (output.confidence.level !== context.confidence) report("confidence_changed", "confidence.level", output.confidence.level);

  if (output.allocations.length !== context.allocations.length) report("allocation_changed", "allocations");
  output.allocations.forEach(({ instrument, amount, quantity, facts: cited }, index) => {
    const at = `allocations.${index}`;
    const planned = context.allocations.find((allocation) => allocation.instrument === instrument);
    const isRepeated = output.allocations.findIndex((allocation) => allocation.instrument === instrument) !== index;
    if (!instruments.has(instrument)) report("unknown_instrument", at, instrument);
    else if (planned === undefined || isRepeated || planned.amount !== amount || planned.quantity !== quantity) report("allocation_changed", at, `${instrument}: ${amount}, ${quantity}`);
    checkRefs({ at: `${at}.facts`, facts: cited }, planned?.facts ?? []);
  });

  checkRefs({ at: "summary.facts", facts: output.summary.facts }, []);
  checkText({ at: "summary.text", ...output.summary });

  for (const [section, meanings] of SECTIONS) {
    const [items, path] = section === "confidence" ? [output.confidence.reasons, "confidence.reasons"] : [output[section], section];
    const found = context.findings[section];
    items.forEach((item, index) => {
      const at = `${path}.${index}`;
      const about = found.filter(({ code }) => code === item.code);
      if (about.length === 0) report("unknown_finding", `${at}.code`, item.code);
      checkRefs({ at: `${at}.facts`, facts: item.facts }, about.flatMap(({ facts: proof }) => proof));
      checkText({ ...item, at: `${at}.text` });
    });
    // Nothing that Iuno found may go unsaid, least of all a risk.
    for (const code of Object.keys(meanings)) {
      if (found.some((finding) => finding.code === code) && !items.some((item) => item.code === code)) report("missing_finding", path, code);
    }
  }

  output.alternatives.forEach(({ instrument, text, facts: cited }, index) => {
    const at = `alternatives.${index}`;
    if (instruments.get(instrument)?.role !== "alternative") report("unknown_instrument", `${at}.instrument`, instrument);
    checkRefs({ at: `${at}.facts`, facts: cited }, context.facts.flatMap((fact) => fact.instrument === instrument ? [fact.ref] : []));
    checkText({ at: `${at}.text`, text, facts: cited });
  });

  return { version: VALIDATOR_VERSION, violations, output: violations.length === 0 ? output : null };
}
