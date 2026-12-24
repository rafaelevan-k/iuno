import { AssetClassSchema, AssistantTopicSchema, type AssetClass, type AssistantTopic } from "@iuno/contracts";
import { z } from "zod";

import { describeValue, type DescribedUnit } from "../describe.js";
import type { GlossaryEntry } from "./glossary.js";

const line = z.string().min(1).max(200);
const ref = (letter: string) => z.string().regex(new RegExp(`^${letter}[1-9]\\d{0,2}$`));
const AboutRefSchema = z.union([ref("i"), ref("g")]);

/** As many as are useful for one answer. The rest is named as missing. */
export const MAX_FACTS = 120;
export const MAX_JOURNAL_ENTRIES = 5;
export const MAX_EARLIER_MESSAGES = 3;
const MAX_JOURNAL_LENGTH = 1_200;
const MAX_ANSWER_LENGTH = 600;

/**
 * Everything that may leave Iuno for a question. Whatever is not named here
 * cannot be sent, at any depth. Not named on purpose: who the user is, single
 * transactions and their notes, emotions, answers to the risk questionnaire,
 * and IDs from the database.
 */
export const AssistantContextSchema = z.strictObject({
  topic: AssistantTopicSchema.exclude(["recommendation"]),
  question: z.string().min(1).max(500),
  today: line,
  /** The conversation so far, the oldest first. */
  earlier: z.array(z.strictObject({ question: z.string().min(1).max(500), answer: z.string().min(1).max(MAX_ANSWER_LENGTH) })).max(MAX_EARLIER_MESSAGES),
  instruments: z.array(z.strictObject({
    ref: ref("i"),
    name: line,
    symbol: line.nullable(),
    assetClass: AssetClassSchema,
    role: z.enum(["asked", "owned", "comparable"]),
  })),
  goals: z.array(z.strictObject({ ref: ref("g"), name: line })),
  facts: z.array(z.strictObject({
    ref: ref("f"),
    label: line,
    about: AboutRefSchema.nullable(),
    value: line,
    asOf: line,
    source: line.nullable(),
  })).max(MAX_FACTS),
  journal: z.array(z.strictObject({
    ref: ref("j"),
    instrument: ref("i").nullable(),
    writtenAt: line,
    thesis: z.string().min(1).max(MAX_JOURNAL_LENGTH),
    expectation: z.string().min(1).max(MAX_JOURNAL_LENGTH).nullable(),
  })).max(MAX_JOURNAL_ENTRIES),
  terms: z.array(z.strictObject({ ref: ref("t"), term: line, meaning: z.string().min(1).max(600) })),
  /** What Iuno already knows to be missing, in words. */
  gaps: z.array(z.string().min(1).max(600)),
});
export type AssistantContext = z.infer<typeof AssistantContextSchema>;

type About = Readonly<{ type: "instrument" | "goal"; id: string }>;
export type AssistantFactInput = Readonly<{
  /** What the value is, such as "Porsi dari portofolio". Written by Iuno, or a name behind it. */
  label: string;
  value: string;
  unit: DescribedUnit;
  about: About | null;
  asOf: Date;
  source: string | null;
  /** A gain or a loss, so that its sign has to show in a sentence. */
  isChange: boolean;
}>;
export type AssistantJournalInput = Readonly<{ id: string; instrumentId: string | null; writtenAt: Date; thesis: string; expectation: string | null }>;

/** What was collected for a question, in the words of the rest of Iuno. `today` is a day such as "2026-12-24". */
export type AssistantInput = Readonly<{
  topic: Exclude<AssistantTopic, "recommendation">;
  question: string;
  today: string;
  earlier: readonly Readonly<{ question: string; answer: string }>[];
  instruments: readonly Readonly<{ id: string; name: string; symbol: string | null; assetClass: AssetClass; role: AssistantContext["instruments"][number]["role"] }>[];
  goals: readonly Readonly<{ id: string; name: string }>[];
  facts: readonly AssistantFactInput[];
  journal: readonly AssistantJournalInput[];
  terms: readonly GlossaryEntry[];
  gaps: readonly string[];
}>;

/** What the short names in a context stand for. */
export type AssistantRefs = Readonly<{
  facts: ReadonlyMap<string, AssistantFactInput>;
  journal: ReadonlyMap<string, AssistantJournalInput>;
  terms: ReadonlyMap<string, GlossaryEntry>;
}>;
export type AssistantData = Readonly<{ context: AssistantContext; refs: AssistantRefs }>;

const dayInJakarta = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" });
const describeMoment = (moment: Date) => describeValue(dayInJakarta.format(moment), "date");
const tidy = (name: string) => name.replace(/\s+/g, " ").trim().slice(0, 200);
const shorten = (text: string, length: number) => text.length <= length ? text : `${text.slice(0, length - 1).trimEnd()}…`;

const withRefs = <Item>(letter: string, items: readonly Item[]) => items.map((item, index) => [`${letter}${index + 1}`, item] as const);

/** Gives everything that was collected a short name, and puts every value into words. */
export function buildAssistantContext(input: AssistantInput): AssistantData {
  const [instruments, goals] = [withRefs("i", input.instruments), withRefs("g", input.goals)];
  const refs = new Map([...instruments, ...goals].map(([name, { id }]) => [id, name]));
  const refOf = (id: string) => {
    const found = refs.get(id);
    if (found === undefined) throw new RangeError("A fact is about something that is not there");
    return found;
  };
  const facts = withRefs("f", input.facts);
  const journal = withRefs("j", input.journal);
  const terms = withRefs("t", input.terms);

  return {
    context: {
      topic: input.topic,
      question: input.question,
      today: describeValue(input.today, "date"),
      earlier: input.earlier.slice(-MAX_EARLIER_MESSAGES).map(({ question, answer }) => ({ question, answer: shorten(answer, MAX_ANSWER_LENGTH) })),
      instruments: instruments.map(([name, { name: fullName, symbol, assetClass, role }]) => ({ ref: name, name: tidy(fullName), symbol: symbol === null ? null : tidy(symbol), assetClass, role })),
      goals: goals.map(([name, goal]) => ({ ref: name, name: tidy(goal.name) })),
      facts: facts.map(([name, { label, value, unit, about, asOf, source }]) => ({
        ref: name, label: tidy(label), about: about === null ? null : refOf(about.id),
        value: describeValue(value, unit), asOf: describeMoment(asOf), source: source === null ? null : tidy(source),
      })),
      journal: journal.map(([name, { instrumentId, writtenAt, thesis, expectation }]) => ({
        ref: name, instrument: instrumentId === null ? null : refs.get(instrumentId) ?? null, writtenAt: describeMoment(writtenAt),
        thesis: shorten(thesis, MAX_JOURNAL_LENGTH), expectation: expectation === null ? null : shorten(expectation, MAX_JOURNAL_LENGTH),
      })),
      terms: terms.map(([name, { term, meaning }]) => ({ ref: name, term, meaning })),
      gaps: [...input.gaps],
    },
    refs: { facts: new Map(facts), journal: new Map(journal), terms: new Map(terms) },
  };
}
