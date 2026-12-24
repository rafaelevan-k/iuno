import type { AssistantTopic, ScenarioParameters } from "@iuno/contracts";
import { formatDecimal } from "@iuno/domain/decimal";

import { takeOutNames } from "../validation/names.js";
import { findNumbers, ONE } from "../validation/numbers.js";
import { GLOSSARY, type GlossaryEntry } from "./glossary.js";

/*
 * Tells what a question is about without a model, so that only the data that it
 * needs is collected, and a question about what to buy never reaches one. A
 * model still gets to say that it was something else after all.
 */

const PRODUCT = "(?:saham|reksa\\s?dana|obligasi|sbn|instrumen|produk|investasi)";
const words = (upTo: number) => `(?:\\p{L}+\\s+){0,${upTo}}`;
const rule = (source: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`, "iu");

/** Asks for something to buy. */
const WHAT_TO_BUY = [
  rule(`(?:beli|membeli|borong)\\s+(?:${PRODUCT}\\s+)?(?:apa|(?:yang\\s+)?mana)`),
  rule(`(?:apa|mana)\\s+(?:saja\\s+)?yang\\s+${words(3)}(?:ku|kau)?(?:beli|dibeli|membeli)`),
  rule(`rekomendasi(?:kan|in)|(?:minta|kasih|beri|berikan|buat|buatkan|cari|carikan|butuh|mau|ada)\\s+${words(2)}rekomendasi(?:nya)?`),
  /^\s*rekomendasi\b(?!\s+(?:terakhir|kemarin|tadi|itu|ini|sebelumnya))/iu,
  rule(`(?:investasi(?:kan)?|diinvestasikan|taruh|ditaruh|alokasikan|dialokasikan|masukkan|dimasukkan|simpan|disimpan|putar|diputar)\\s+${words(4)}(?:ke|di)\\s?mana`),
  rule(`(?:ke|di)\\s?mana\\s+${words(4)}(?:investasi(?:kan)?|diinvestasikan|taruh|ditaruh|menaruh|dialokasikan|dimasukkan|berinvestasi)`),
  rule(`${PRODUCT}\\s+(?:apa|mana)\\s+(?:yang\\s+)?${words(1)}(?:bagus|cocok|layak|menarik|terbaik|aman|tepat)`),
  rule("investasi\\s+(?:di\\s+|ke\\s+)?apa"),
];
/** Asks whether to buy more, which is the same question about one instrument. */
const WHETHER_TO_BUY = rule(`(?:harus|sebaiknya|perlu|boleh|layak|saatnya|waktunya|tepat|mending|bagusnya|cocok)(?:kah)?\\s+${words(3)}(?:beli|membeli|dibeli|borong|(?:tambah|nambah|menambah|ditambah|top\\s?up)(?!\\s+(?:setoran|kontribusi|tabungan|dana)))`);
const SELL_OR_KEEP = rule("(?:ku|kau)?(?:jual|lepas|cairkan|tahan|pertahankan)|menjual|dijual|melepas|mencairkan|dicairkan|menahan|ditahan|mempertahankan|dipertahankan");
const ABOUT_A_HOLDING = rule("alternatif(?:nya)?|bandingkan|dibanding(?:kan)?|ganti|diganti|pindah(?:kan)?|dipindahkan|tinjau|ditinjau|evaluasi|dievaluasi|review");
const WHAT_IT_MEANS = rule("apa(?:kah)?\\s+(?:itu|arti(?:nya)?|maksud(?:nya)?|definisi(?:nya)?|yang\\s+dimaksud)|(?:apa\\s+)?(?:beda(?:nya)?|perbedaan(?:nya)?)|arti(?:nya)?\\s+apa|maksudnya\\s+apa|itu\\s+apa|pengertian|definisi|jelaskan\\s+istilah");
const OWN = /(?<!\p{L})(?:aku|saya|gue|gw|kepemilikan|portofolio|ledger|rekomendasi|\p{L}{3,}ku)(?!\p{L})/iu;

const CONDITION = rule("kalau|jika|bila|apabila|seandainya|andai(?:kan)?|misal(?:nya|kan)?|saat|ketika|skenario|simulasi(?:kan)?|dampak(?:nya)?|pengaruh(?:nya)?");
const SCENARIO = rule("skenario|simulasi(?:kan)?|stress\\s?test|krisis");

type Change = Partial<ScenarioParameters>;
export type AskedScenario = Readonly<{
  /** Null when the question names no change that Iuno can calculate; then the ready-made scenarios stand in. */
  parameters: Change | null;
  /** The question left out how much, so Iuno chose. */
  isSizeAssumed: boolean;
  /** It asks for something that the scenarios do not cover, such as rising prices. */
  isNotCovered: boolean;
}>;

const UP = /\b(?:naik|kenaikan|meningkat|bertambah|ditambah|tambah)\b/i;
const DOWN = /\b(?:turun|penurunan|menurun|jatuh|anjlok|ambruk|koreksi|crash|merosot|berkurang|dikurangi|dipotong|hilang)\b/i;
const HUNDREDTH = ONE / 100n;

/** The first percentage after `from`, else the last one before it, such as "1.5". */
function percentNear(text: string, from: number): string | undefined {
  const percents = findNumbers(text).filter((number) => number.kind === "percent" || number.kind === "percentage_points" || number.kind === "percent_per_year");
  const nearest = percents.find(({ start }) => start >= from) ?? percents.at(-1);
  if (nearest === undefined || !("size" in nearest) || nearest.size % HUNDREDTH !== 0n) return undefined;
  return formatDecimal(nearest.size / HUNDREDTH, 2);
}

/** Splits "suku bunga naik 1% dan pasar turun 20%" into its two changes. */
const partsOf = (question: string) => question.split(/,(?!\d)|;|\s(?:dan|lalu|serta|sekaligus|sambil)\s/i);

/** The change that a question wants to see calculated; null when it is not about one. */
export function findScenario(question: string): AskedScenario | null {
  if (!CONDITION.test(question) && !SCENARIO.test(question)) return null;
  const parameters: Change = {};
  let [isSizeAssumed, isNotCovered] = [false, false];
  const sized = (percent: string | undefined, usual: string) => {
    if (percent === undefined) isSizeAssumed = true;
    return percent ?? usual;
  };
  for (const part of partsOf(question)) {
    const [isUp, isDown] = [UP.test(part), DOWN.test(part)];
    const at = (pattern: RegExp) => pattern.exec(part)?.index;
    const rate = at(/suku bunga|bunga acuan|bi[- ]?rate/i);
    const job = at(/\bphk\b|kehilangan (?:pekerjaan|penghasilan|kerja)|berhenti (?:kerja|bekerja)|resign|menganggur|nganggur/i);
    const income = at(/penghasilan|gaji|pendapatan|pemasukan/i);
    const contribution = at(/kontribusi|setoran|menabung|nabung|investasi bulanan/i);
    const market = at(/\bpasar\b(?! uang)|ihsg|\bbursa\b|saham/i);
    if (rate !== undefined && (isUp || isDown)) {
      const basisPoints = /(\d+)\s*(?:bps|basis poin)/i.exec(part)?.[1];
      const size = basisPoints === undefined ? sized(percentNear(part, rate), "1") : formatDecimal(BigInt(basisPoints), 2);
      parameters.rateChange = isDown ? `-${size}` : size;
    } else if (job !== undefined || (income !== undefined && isDown)) {
      parameters.incomeDropPercent = job !== undefined || /\bhilang\b/i.test(part) ? "100" : sized(percentNear(part, income!), "50");
    } else if (contribution !== undefined && (isUp || isDown || /\b(?:berhenti|stop)\b/i.test(part))) {
      const size = isUp || isDown ? sized(percentNear(part, contribution), "50") : "100";
      parameters.contributionChangePercent = isUp ? size : `-${size}`;
    } else if (market !== undefined && isDown) {
      parameters.marketDropPercent = sized(percentNear(part, market), "20");
    } else if (market !== undefined && isUp) isNotCovered = true;
  }
  const months = /(\d{1,2}|setahun|sebulan)\s*(bulan|tahun)?/i.exec(/selama\s+(.*)$/i.exec(question)?.[1] ?? "");
  if (parameters.incomeDropPercent !== undefined && months !== null) {
    const count = months[1]!.toLowerCase() === "setahun" ? 12 : months[1]!.toLowerCase() === "sebulan" ? 1 : Number(months[1]) * (months[2]?.toLowerCase() === "tahun" ? 12 : 1);
    if (months[2] !== undefined || !/^\d/.test(months[1]!)) parameters.incomeDropMonths = count;
  }
  const isFound = Object.keys(parameters).length > 0;
  if (!isFound && !isNotCovered && !SCENARIO.test(question)) return null;
  return { parameters: isFound ? parameters : null, isSizeAssumed: isFound && isSizeAssumed, isNotCovered };
}

/** `isAboutInstrument`: the question names one, or was asked on its page. */
export function classifyQuestion(question: string, { isAboutInstrument }: Readonly<{ isAboutInstrument: boolean }>): AssistantTopic {
  if (WHAT_TO_BUY.some((pattern) => pattern.test(question))) return "recommendation";
  if (WHETHER_TO_BUY.test(question) && !SELL_OR_KEEP.test(question)) return "recommendation";
  if (findScenario(question) !== null) return "scenario";
  if (WHAT_IT_MEANS.test(question) && !isAboutInstrument && !OWN.test(question)) return "term";
  return isAboutInstrument || SELL_OR_KEEP.test(question) || ABOUT_A_HOLDING.test(question) ? "holding" : "portfolio";
}

/** What the question says about how much money there is, such as "2000000". */
export function findAmount(question: string): string | null {
  const [amount] = findNumbers(question).flatMap((number) => {
    if (number.kind !== "idr" && number.kind !== "count") return [];
    // "2 juta" is an amount, "2 saham" is not.
    return number.size === 0n || (number.kind === "count" && number.size < 10_000n * ONE) ? [] : [number.size];
  });
  return amount === undefined || amount % HUNDREDTH !== 0n ? null : formatDecimal(amount / HUNDREDTH, 2);
}

/** Codes of shares that are also words that anybody uses. */
const EVERYDAY = new Set(["naik", "laba", "uang", "dana", "emas", "jaya", "asli", "bali", "kota", "mari", "ibu", "raja"]);

/** The instruments that a question names, in the order in which it does. */
export function findNamed(question: string, instruments: readonly Readonly<{ id: string; name: string; symbol: string | null }>[]): string[] {
  const names = instruments.flatMap(({ id, name, symbol }) => [
    { id, name },
    ...(symbol === null || (EVERYDAY.has(symbol.toLowerCase()) && !new RegExp(`(?<![\\p{L}\\p{N}])${symbol}(?![\\p{L}\\p{N}])`, "u").test(question)) ? [] : [{ id, name: symbol }]),
  ]);
  return [...new Set(takeOutNames(question, names).mentions.map(({ id }) => id))];
}

/** The terms that a question uses, the longest name first: "reksa dana saham" is not "saham". */
export function findTerms(question: string, glossary: readonly GlossaryEntry[] = GLOSSARY): GlossaryEntry[] {
  const { mentions } = takeOutNames(question, glossary.flatMap(({ term, aliases }) => [term, ...aliases].map((name) => ({ id: term, name }))));
  const named = new Set(mentions.map(({ id }) => id));
  return glossary.filter(({ term }) => named.has(term));
}
