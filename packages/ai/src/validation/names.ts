/** Something that is mentioned by its own name. Both are the start and the end in the text. */
export type Mention = Readonly<{ id: string; start: number; end: number }>;

const FILLER = "•";
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Takes known names out of a text, so that the digits and capitals in them are
 * not read as something else. Everything else stays where it was.
 */
export function takeOutNames(text: string, names: readonly Readonly<{ id: string; name: string }>[]): { rest: string; mentions: Mention[] } {
  let rest = text;
  const mentions: Mention[] = [];
  // "Dana Kas Plus" before "Dana Kas".
  for (const { id, name } of [...names].sort((left, right) => right.name.length - left.name.length)) {
    rest = rest.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(name)}(?![\\p{L}\\p{N}])`, "giu"), (match: string, start: number) => {
      mentions.push({ id, start, end: start + match.length });
      return FILLER.repeat(match.length);
    });
  }
  return { rest, mentions: mentions.sort((left, right) => left.start - right.start) };
}

/** Words that may have a capital in the middle of a sentence without naming anything that Iuno did not mention. */
const COMMON = new Set([
  "iuno", "indonesia", "ai", "rp", "idr", "wib", "sbn", "nab", "bei", "bi", "ojk", "lps",
  "januari", "februari", "maret", "april", "mei", "juni", "juli", "agustus", "september", "oktober", "november", "desember",
  "reksa", "dana", "saham", "obligasi", "negara", "korporasi", "pasar", "uang", "kas", "ritel", "darurat", "portofolio", "ledger",
]);
/** What Iuno has no data on, and money that is not rupiah. */
const OTHER_ASSETS = /\b(?:bitcoin|ethereum|kripto|crypto|forex|valas|emas|properti|deposito|asuransi|dolar|usd)\b|[$€£¥]/giu;

/**
 * Names that are not in the data. Indonesian only writes names with a capital
 * in the middle of a sentence; at the start, only a code such as "BBCA" shows.
 */
export function findUnknownNames(rest: string): string[] {
  const found = [...rest.matchAll(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{N}&]*(?:[ -]\p{Lu}[\p{L}\p{N}&]*)*/gu)].flatMap(({ 0: phrase, index }) => {
    const isAtStart = /(?:^|[.!?:;\n]["“(]?)\s*["“(]?$/.test(rest.slice(0, index));
    const words = phrase.split(/[ -]/).filter((word, position) => !COMMON.has(word.toLowerCase()) && (!isAtStart || position > 0 || /^[\p{Lu}\p{N}]{3,}$/u.test(word)));
    // "Bagian ROE" is only about "ROE", but "Bank Lain" could be a name as a whole.
    const isOnlyCodes = isAtStart && words.length > 0 && !words.includes(phrase.split(/[ -]/)[0]!) && words.every((word) => /^[\p{Lu}\p{N}]{2,}$/u.test(word));
    return words.length === 0 ? [] : [isOnlyCodes ? words.join(" ") : phrase];
  });
  return [...found, ...[...rest.matchAll(OTHER_ASSETS)].map(([asset]) => asset)];
}
