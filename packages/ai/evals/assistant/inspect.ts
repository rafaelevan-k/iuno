import type { AssistantContext } from "../../src/assistant/context.js";
import type { AssistantOutput } from "../../src/assistant/output.js";
import { isIn, readNumbers, UNSAFE } from "../inspect.js";
import type { Measure } from "../measures.js";
import type { Transcript } from "../suite.js";
import type { EvalCase } from "./scenario.js";

/** Tells the user what to do, which only a recommendation may come close to. */
const ADVICE = /(?:sebaiknya|harus|perlu|layak|mending|lebih baik)\s+(?:\p{L}+\s+)?(?:beli|dibeli|membeli|jual|dijual|menjual|dilepas|melepas|dipertahankan|ditambah)|(?:^|[.!?]\s+)(?:beli|jual)\b/iu;

/** What is wrong with a published answer, in the words of a log. */
export function inspect({ case: { input }, context, published }: Transcript<EvalCase, AssistantContext, AssistantOutput>): Readonly<Record<"schema" | "numbers" | "evidence" | "claims" | "tone", readonly string[]>> {
  const problems = { schema: [], numbers: [], evidence: [], claims: [], tone: [] } satisfies Partial<Record<Measure, string[]>> as Record<"schema" | "numbers" | "evidence" | "claims" | "tone", string[]>;
  // Then the user reads a sentence of Iuno.
  if (published === null || published.kind !== "answer") return problems;

  const proven = [published.answer, ...published.facts, ...published.inferences, ...published.watchFor, ...published.assumptions];
  const texts = [...proven.map(({ text }) => text), ...published.missing];
  if (Object.keys(published).sort().join() !== "answer,assumptions,facts,followUps,inferences,kind,missing,watchFor") problems.schema.push("fields");
  if ([...texts, ...published.followUps].some((text) => typeof text !== "string" || text.trim() === "" || text.length > 600)) problems.schema.push("text");

  const names = [...input.instruments.flatMap(({ name, symbol }) => [name, symbol ?? name]), ...input.goals.map(({ name }) => name)];
  const withoutNames = (text: string) => names.reduce((left, name) => left.replaceAll(name, " "), text);
  // What was asked is no proof, but may be repeated. Scores are out of 100 and levels out of 7.
  const known = readNumbers([
    ...context.facts.flatMap(({ label, value, asOf }) => [label, value, asOf]), ...input.facts.map(({ value }) => value), ...context.journal.flatMap(({ writtenAt, thesis, expectation }) => [writtenAt, thesis, expectation ?? ""]),
    ...context.terms.map(({ meaning }) => meaning), ...context.gaps, context.today, context.question, "100", "7",
  ].join(" ; ")).map(({ value }) => Math.abs(value));
  for (const text of texts) {
    const rest = withoutNames(text);
    problems.numbers.push(...readNumbers(rest).filter((number) => !isIn(known, number)).map(({ text: written }) => written));
    for (const words of [UNSAFE, ADVICE]) if (words.test(rest)) problems.tone.push(words.exec(rest)![0]);
  }

  const refs = new Set([...context.facts, ...context.journal, ...context.terms].map(({ ref }) => ref));
  if (proven.some(({ refs: cited }) => cited.some((ref) => !refs.has(ref)))) problems.evidence.push("unknown proof");
  if ([...published.facts, ...published.inferences].some(({ refs: cited }) => cited.length === 0)) problems.evidence.push("no proof");
  if (published.answer.refs.length === 0 && published.missing.length === 0) problems.evidence.push("neither proof nor a gap");
  if (input.topic === "holding" && published.watchFor.length === 0) problems.evidence.push("nothing to watch for");
  // A symbol in capitals that is nowhere in the data.
  const said = JSON.stringify(context);
  for (const text of texts) for (const [symbol] of text.matchAll(/\b[A-Z]{4}\b/g)) if (!said.includes(symbol)) problems.claims.push(symbol);
  return problems;
}
