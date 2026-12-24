import type { AssistantData } from "../assistant/context.js";
import { AssistantOutputSchema, type AssistantOutput } from "../assistant/output.js";
import { checkText, type Name } from "./check-text.js";
import { knownValue, numbersIn, type Known } from "./known.js";
import type { Violation, ViolationCode } from "./violations.js";
import { ASSISTANT_WORDING_RULES } from "./wording.js";

/** Stored with everything that passed. Change it when the same answer gives another result. */
export const ASSISTANT_VALIDATOR_VERSION = "assistant-validator-v1";

export type AssistantVerdict = Readonly<{
  version: string;
  violations: readonly Violation[];
  /** Null as long as there is a violation. */
  output: AssistantOutput | null;
}>;

/** Says that a number comes from the question, so that nobody takes it for a fact. */
const QUOTES_THE_QUESTION = /\b(?:yang\s+)?kamu\s+(?:sebut|sebutkan|tulis|tuliskan|tanyakan)\b|\bpertanyaanmu\b/i;
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "Kalau pasar turun 20%?" holds a number that nobody claims to be true. */
const SUPPOSES = /\b(?:kalau|jika|bila|seandainya|andai)\b/i;
const ABOUT_NUMBERS: readonly ViolationCode[] = ["unknown_number", "uncited_number", "wrong_unit", "wrong_direction", "wrong_subject"];

/** Every text in the data, to tell a name that is in it from one that is not. */
const textsOf = (content: unknown): string[] =>
  typeof content === "string" ? [content] : content !== null && typeof content === "object" ? Object.values(content).flatMap(textsOf) : [];

/**
 * Checks an answer of the assistant against the data that it was given. Pure,
 * like the check of an explanation, and with the same rules for numbers.
 */
export function validateAssistantAnswer({ context, refs }: AssistantData, answer: unknown): AssistantVerdict {
  const version = ASSISTANT_VALIDATOR_VERSION;
  const parsed = AssistantOutputSchema.safeParse(answer);
  if (!parsed.success) {
    const places = [...new Set(parsed.error.issues.map(({ path }) => path.join(".")))];
    return { version, violations: places.map((at) => ({ code: "schema", at, found: null })), output: null };
  }
  const output = parsed.data;
  // Iuno writes what the user reads then.
  if (output.kind !== "answer") return { version, violations: [], output };

  const violations: Violation[] = [];
  const report = (code: ViolationCode, at: string, found: string | null = null) => { violations.push({ code, at, found }); };

  const names: Name[] = [
    ...context.instruments.flatMap(({ ref, name, symbol }) => [{ id: ref, name }, ...(symbol === null ? [] : [{ id: ref, name: symbol }])]),
    ...context.goals.map(({ ref, name }) => ({ id: ref, name })),
  ];
  const everythingSaid = textsOf(context).join("\n");
  const isNamed = (name: string) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(name)}(?![\\p{L}\\p{N}])`, "iu").test(everythingSaid);

  /** What each piece of proof says, in numbers. */
  const proof = new Map<string, Known[]>([
    ...context.facts.map(({ ref, label, about, asOf }): [string, Known[]] => {
      const { value, unit, isChange } = refs.facts.get(ref)!;
      const words = context.facts.find((fact) => fact.ref === ref)!.value;
      return [ref, [...(unit === "date" ? numbersIn(words, about) : [knownValue({ value, unit }, about, isChange)]), ...numbersIn(label, about), ...numbersIn(asOf)]];
    }),
    ...context.journal.map(({ ref, writtenAt, thesis, expectation }): [string, Known[]] => [ref, [writtenAt, thesis, expectation].flatMap((text) => numbersIn(text))]),
    ...context.terms.map(({ ref, meaning }): [string, Known[]] => [ref, numbersIn(meaning)]),
  ]);
  const everything = [...proof.values()].flat();
  const asked = numbersIn(context.question);
  const general = [...numbersIn(context.today), ...context.gaps.flatMap((gap) => numbersIn(gap))];

  /** `cited` is null for a text that is not about proof, which may use every number that there is. */
  function check(at: string, text: string, cited: readonly string[] | null, reportHere = report) {
    const known = cited === null ? [...everything, ...asked] : [...cited.flatMap((ref) => proof.get(ref) ?? []), ...(QUOTES_THE_QUESTION.test(text) ? asked : [])];
    checkText({ at, text }, { names, knownTo: () => [...known, ...general], everything, wording: ASSISTANT_WORDING_RULES, isNamed, report: reportHere });
  }
  function checkStatement(at: string, { text, refs: cited }: Readonly<{ text: string; refs: readonly string[] }>) {
    for (const ref of cited) if (!proof.has(ref)) report("unknown_fact", `${at}.refs`, ref);
    check(`${at}.text`, text, cited);
  }

  checkStatement("answer", output.answer);
  if (output.answer.refs.length === 0 && output.missing.length === 0) report("no_evidence", "answer.refs");
  output.facts.forEach((statement, index) => { checkStatement(`facts.${index}`, statement); });
  output.inferences.forEach((statement, index) => { checkStatement(`inferences.${index}`, statement); });
  output.watchFor.forEach((statement, index) => { checkStatement(`watchFor.${index}`, statement); });
  output.assumptions.forEach(({ text, refs: cited }, index) => {
    for (const ref of cited) if (!proof.has(ref)) report("unknown_fact", `assumptions.${index}.refs`, ref);
    check(`assumptions.${index}.text`, text, null);
  });
  output.missing.forEach((text, index) => { check(`missing.${index}`, text, null); });
  output.followUps.forEach((text, index) => {
    check(`followUps.${index}`, text, null, (code, at, found) => { if (!SUPPOSES.test(text) || !ABOUT_NUMBERS.includes(code)) report(code, at, found); });
  });
  if (context.topic === "holding" && output.watchFor.length === 0) report("missing_watch_for", "watchFor");

  return { version, violations, output: violations.length === 0 ? output : null };
}
