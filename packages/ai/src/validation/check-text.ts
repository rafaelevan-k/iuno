import { clauseAround, compare, isWrongWay, type Known } from "./known.js";
import { findUnknownNames, takeOutNames, type Mention } from "./names.js";
import { findNumbers, type FoundNumber } from "./numbers.js";
import type { ViolationCode } from "./violations.js";
import { findForbiddenWording, sentencesOf, WORDING_RULES, type WordingRule } from "./wording.js";

export type Name = Readonly<{
  /** Empty for a name that no number belongs to. */
  id: string;
  name: string;
}>;

type Rules = Readonly<{
  /** Everything that may be called by its name. */
  names: readonly Name[];
  /** The numbers that this text may use, given what it mentions. */
  knownTo: (mentioned: ReadonlySet<string>) => readonly Known[];
  /** The numbers of all facts, to tell one that was not cited from one that was made up. */
  everything: readonly Known[];
  wording?: readonly WordingRule[];
  /** For names that may be repeated although no number belongs to them. */
  isNamed?: (name: string) => boolean;
  report: (code: ViolationCode, at: string, found: string) => void;
}>;

/** Checks the names, the numbers, and the tone of one text. Gives the text without the names, and its numbers. */
export function checkText({ at, text }: Readonly<{ at: string; text: string }>, { names, knownTo, everything, wording = WORDING_RULES, isNamed, report }: Rules): { rest: string; numbers: FoundNumber[] } {
  const { rest, mentions } = takeOutNames(text, names);
  const numbers = findNumbers(rest);
  const withoutNumbers = numbers.reduce((words, { start, end }) => `${words.slice(0, start)}${"•".repeat(end - start)}${words.slice(end)}`, rest);
  for (const name of findUnknownNames(withoutNumbers)) if (isNamed?.(name) !== true) report("unknown_name", at, name);
  for (const { code, found } of findForbiddenWording(rest, wording)) report(code, at, found);

  const mentioned = new Set(mentions.flatMap(({ id }) => id === "" ? [] : [id]));
  const known = knownTo(mentioned);

  /**
   * "RDSA turun 5%, RDSB 8%" says of each number whose it is. In "Biayanya 2%,
   * RDSB 1%" the first is of something else, so a later name says nothing.
   */
  function subjectsOf(number: FoundNumber, sentence: string, position: number): ReadonlySet<string> {
    if (number.kind === "date") return mentioned;
    const { start, end } = clauseAround(sentence, position);
    const offset = number.start - position;
    const idsOf = (isMeant: (mention: Mention) => boolean) => new Set(mentions.filter((mention) => mention.id !== "" && isMeant(mention)).map(({ id }) => id));
    const here = idsOf((mention) => mention.start >= offset + start && mention.end <= offset + end);
    return here.size > 0 ? here : idsOf((mention) => mention.end <= number.start);
  }

  function checkNumber(number: FoundNumber, sentence: string, position: number) {
    if (number.kind === "unreadable") return report("unknown_number", at, number.text);
    const matches = known.filter((candidate) => compare(number, candidate) === "same");
    if (matches.length === 0) {
      if (known.some((candidate) => compare(number, candidate) === "other_unit")) return report("wrong_unit", at, number.text);
      return report(everything.some((candidate) => compare(number, candidate) === "same") ? "uncited_number" : "unknown_number", at, number.text);
    }
    // Enough when it is right about one of them.
    const subjects = subjectsOf(number, sentence, position);
    const aboutThis = matches.filter(({ about }) => about === null || subjects.size === 0 || subjects.has(about));
    if (aboutThis.length === 0) return report("wrong_subject", at, number.text);
    if (number.kind !== "date" && aboutThis.every((candidate) => isWrongWay(number, candidate, sentence, position))) report("wrong_direction", at, number.text);
  }

  let offset = 0;
  for (const sentence of sentencesOf(rest)) {
    const start = rest.indexOf(sentence, offset);
    offset = start + sentence.length;
    for (const number of numbers) if (number.start >= start && number.start < offset) checkNumber(number, sentence, number.start - start);
  }
  return { rest, numbers };
}
