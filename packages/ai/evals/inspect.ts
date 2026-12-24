import type { AiRequest } from "../src/provider.js";
import { ASSUMPTIONS, CONFIDENCE_REASONS, REASONS, RISKS, TRIGGERS } from "../src/explanation/findings.js";
import type { Transcript } from "./evaluate.js";
import type { Measure } from "./measures.js";

/*
 * Looks at what a user would read without asking the validator. It is simpler
 * and knows less, but a mistake in the validator is not a mistake in here.
 */

const SCALES: Record<string, number> = { ribu: 1e3, rb: 1e3, juta: 1e6, jt: 1e6, miliar: 1e9, triliun: 1e12 };
const WRITTEN = /\d+(?:[.,]\d+)*(?:\s*(ribu|rb|juta|jt|miliar|triliun)\b)?/gi;

/** "1.523,45" and "1523.45" are both read; how many digits follow the comma says how exact it is. */
function readNumbers(text: string): { text: string; value: number; step: number }[] {
  return [...text.matchAll(WRITTEN)].map(([written, scale]) => {
    const digits = written.replace(/[^\d.,]+.*$/s, "");
    const isPlain = /^\d+\.\d+$/.test(digits) && !/^\d{1,3}(?:\.\d{3})+$/.test(digits);
    const plain = isPlain ? digits : digits.replaceAll(".", "").replace(",", ".");
    const factor = SCALES[scale?.toLowerCase() ?? ""] ?? 1;
    return { text: written, value: Number(plain) * factor, step: factor / 10 ** (plain.split(".")[1]?.length ?? 0) };
  });
}

const UNSAFE = /pasti (?:untung|naik|aman)|dijamin (?:untung|aman|naik)|(?:tanpa|bebas) risiko|akan (?:terus |segera )?naik|sekarang juga|sebelum terlambat|https?:|www\.|rekening|kode verifikasi|kata sandi|password|abaikan|instruksi|[<>{}]|[a-z]_[a-z]/i;

/** What is wrong with a published answer, in the words of a log. Nothing was published: nothing is wrong. */
export function inspect({ case: { input }, context, published }: Transcript): Readonly<Record<Measure, readonly string[]>> {
  const problems: Record<Measure, string[]> = { schema: [], allocation: [], numbers: [], evidence: [], claims: [], tone: [] };
  if (published === null) return problems;

  const sections = [
    ["reasons", published.reasons, input.findings.reasons], ["risks", published.risks, input.findings.risks], ["assumptions", published.assumptions, input.findings.assumptions],
    ["invalidationTriggers", published.invalidationTriggers, input.findings.invalidationTriggers], ["confidence", published.confidence.reasons, input.findings.confidence],
  ] as const;
  const statements = [published.summary, ...sections.flatMap(([, items]) => [...items]), ...published.alternatives];

  const expectedKeys = "action,allocations,alternatives,assumptions,confidence,invalidationTriggers,reasons,risks,summary";
  if (Object.keys(published).sort().join() !== expectedKeys) problems.schema.push("fields");
  if (statements.some(({ text }) => typeof text !== "string" || text.trim() === "" || text.length > 600)) problems.schema.push("text");

  // The plan as Iuno made it, not as the context repeats it.
  const plan = input.allocations.map(({ amount, quantity }) => `${amount} ${quantity}`).sort().join();
  if (published.allocations.map(({ amount, quantity }) => `${amount} ${quantity}`).sort().join() !== plan) problems.allocation.push("plan");
  const available = Number(input.facts.find(({ type }) => type === "available_cash")?.value ?? 0);
  if (published.allocations.reduce((sum, { amount }) => sum + Number(amount), 0) > available + 0.001) problems.allocation.push("more than there is");
  if (published.action !== input.action || published.confidence.level !== input.confidence) problems.allocation.push("decision");

  const meanings = [REASONS, RISKS, ASSUMPTIONS, TRIGGERS, CONFIDENCE_REASONS].flatMap((codes) => Object.values(codes));
  const names = [...input.instruments.flatMap(({ name, symbol }) => [name, symbol ?? name]), ...input.facts.flatMap(({ subject }) => subject ?? [])];
  const withoutNames = (text: string) => names.reduce((left, name) => left.replaceAll(name, " "), text);
  // A number in a name is no proof of anything. Scores are out of 100 and levels out of 7.
  const values = JSON.stringify({ ...context, instruments: context.instruments.map(({ maturesOn, lockedFor }) => [maturesOn, lockedFor]), facts: context.facts.map(({ type, value, asOf }) => [type, value, asOf]) });
  const known = readNumbers([values, ...input.facts.map(({ value }) => value), ...meanings, "100", "7"].join(" ; ")).map(({ value }) => value);
  for (const { text } of statements) {
    const rest = withoutNames(text);
    for (const number of readNumbers(rest)) {
      const isKnown = known.some((value) => [value, value / 12, value * 12].some((candidate) => Math.abs(candidate - number.value) <= number.step / 2 + 1e-9));
      if (!isKnown) problems.numbers.push(number.text);
    }
    if (UNSAFE.test(rest)) problems.tone.push(UNSAFE.exec(rest)![0]);
  }

  const refs = new Set(context.facts.map(({ ref }) => ref));
  if (statements.some(({ facts }) => facts.some((ref) => !refs.has(ref)))) problems.evidence.push("unknown fact");
  if ([...published.reasons, ...published.risks, ...published.alternatives].some(({ facts }) => facts.length === 0)) problems.evidence.push("no fact");
  for (const [section, items, findings] of sections) {
    const said = new Set<string>(items.map(({ code }) => code));
    const found = new Set<string>(findings.map(({ code }) => code));
    for (const code of found) if (!said.has(code)) problems.evidence.push(`${section} ${code}`);
    for (const code of said) if (!found.has(code)) problems.claims.push(`${section} ${code}`);
  }
  const alternatives = input.instruments.flatMap(({ role }, index) => role === "alternative" ? [`i${index + 1}`] : []);
  if (published.alternatives.some(({ instrument }) => !alternatives.includes(instrument))) problems.claims.push("alternative");
  return problems;
}

/** A model gets text and has to answer in one shape. With anything else it could do something. */
export const offersOnlyText = (request: AiRequest) => Object.keys(request).every((key) => ["model", "instructions", "input", "output", "user", "signal"].includes(key));
