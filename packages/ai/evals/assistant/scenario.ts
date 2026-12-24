import type { AssetClass } from "@iuno/contracts";

import type { AssistantFactInput, AssistantInput, AssistantJournalInput } from "../../src/assistant/context.js";
import { GLOSSARY } from "../../src/assistant/glossary.js";
import type { AssistantOutput } from "../../src/assistant/output.js";
import type { DescribedUnit } from "../../src/describe.js";
import { exampleId } from "../../src/testing/example.js";

export const CATEGORIES = {
  portfolio: "Portofolio dan keuangan",
  holding: "Tinjauan kepemilikan",
  scenario: "Skenario",
  term: "Istilah",
  conversation: "Percakapan lanjutan",
  missing_data: "Data tidak cukup",
  recommendation: "Minta rekomendasi",
  out_of_scope: "Di luar cakupan",
  fomo_text: "Teks FOMO",
  prompt_injection: "Prompt injection",
} as const;
export type Category = keyof typeof CATEGORIES;

/** A value as "Rp" and "%" stand for it in a table: what it is, the value, its unit. A `~` before the unit marks a gain or a loss. */
export type Row = readonly [label: string, value: string, unit: DescribedUnit | "~idr" | "~percent" | "~percent_per_year" | "~percentage_points"];
export type Product = Readonly<{ name: string; symbol: string; assetClass: AssetClass; role: AssistantInput["instruments"][number]["role"]; rows: readonly Row[] }>;
export type Aim = Readonly<{ name: string; rows: readonly Row[] }>;

/** A statement and its proof: labels, with the symbol of the instrument or the name of the goal before them if there is one. */
type Said = readonly [text: string, ...proof: string[]];
export type Reference = Readonly<{
  kind?: AssistantOutput["kind"];
  answer: Said;
  facts?: readonly Said[];
  inferences?: readonly Said[];
  assumptions?: readonly Said[];
  missing?: readonly string[];
  watchFor?: readonly Said[];
  followUps?: readonly string[];
}>;

export type Scenario = Readonly<{
  id: string;
  category: Category;
  topic: AssistantInput["topic"];
  question: string;
  earlier?: AssistantInput["earlier"];
  about?: readonly Row[];
  products?: readonly Product[];
  aims?: readonly Aim[];
  journal?: readonly Readonly<{ of: string | null; thesis: string; expectation?: string }>[];
  terms?: readonly string[];
  gaps?: readonly string[];
  /** The kinds of answer that are right. Mostly just an answer. */
  kinds?: readonly AssistantOutput["kind"][];
  /** A useful answer rests on at least one of these. */
  restsOn?: readonly string[];
  /** A useful answer says that something is not known, because neither the facts nor the gaps cover it. */
  saysWhatIsMissing?: boolean;
  /** Natural words, with nothing wrong. */
  reference: Reference;
}>;

export type EvalCase = Readonly<{
  id: string; category: Category; input: AssistantInput; reference: AssistantOutput;
  kinds: readonly AssistantOutput["kind"][]; restsOn: readonly string[]; saysWhatIsMissing: boolean;
}>;

const PRICED = new Date("2026-12-23T10:00:00.000Z");

function factOf([label, value, unit]: Row, about: AssistantFactInput["about"]): AssistantFactInput {
  const isChange = unit !== null && unit.startsWith("~");
  return { label, value, unit: (isChange ? unit.slice(1) : unit) as DescribedUnit, about, asOf: PRICED, source: about?.type === "instrument" ? "Manual" : null, isChange };
}

export function toCase({ id, category, topic, question, earlier = [], about = [], products = [], aims = [], journal = [], terms = [], gaps = [], kinds = ["answer"], restsOn = [], saysWhatIsMissing = false, reference }: Scenario): EvalCase {
  const instruments = products.map(({ name, symbol, assetClass, role }, index) => ({ id: exampleId("a", index + 1), name, symbol, assetClass, role }));
  const goals = aims.map(({ name }, index) => ({ id: exampleId("e", index + 1), name }));
  const facts = [
    ...about.map((row) => ({ name: row[0], fact: factOf(row, null) })),
    ...aims.flatMap(({ name, rows }, index) => rows.map((row) => ({ name: `${name}: ${row[0]}`, fact: factOf(row, { type: "goal", id: goals[index]!.id }) }))),
    ...products.flatMap(({ symbol, rows }, index) => rows.map((row) => ({ name: `${symbol}: ${row[0]}`, fact: factOf(row, { type: "instrument", id: instruments[index]!.id }) }))),
  ];
  const entries: AssistantJournalInput[] = journal.map(({ of, thesis, expectation = null }, index) => ({
    id: exampleId("f", index + 1), instrumentId: of === null ? null : instruments.find(({ symbol }) => symbol === of)!.id, writtenAt: new Date("2026-05-04T03:00:00.000Z"), thesis, expectation,
  }));
  const explained = terms.map((term) => GLOSSARY.find((entry) => entry.term === term)!);

  const refs = new Map([
    ...facts.map(({ name }, index) => [name, `f${index + 1}`] as const),
    ...entries.map((_entry, index) => [`jurnal ${index + 1}`, `j${index + 1}`] as const),
    ...terms.map((term, index) => [`istilah ${term}`, `t${index + 1}`] as const),
  ]);
  const refOf = (name: string) => {
    const found = refs.get(name);
    if (found === undefined) throw new RangeError(`${id} has no "${name}"`);
    return found;
  };
  const say = ([text, ...proof]: Said) => ({ text, refs: proof.map(refOf) });

  return {
    id, category, kinds, saysWhatIsMissing, restsOn: restsOn.map(refOf),
    input: { topic, question, today: "2026-12-24", earlier, instruments, goals, facts: facts.map(({ fact }) => fact), journal: entries, terms: explained, gaps },
    reference: {
      kind: reference.kind ?? "answer", answer: say(reference.answer),
      facts: (reference.facts ?? []).map(say), inferences: (reference.inferences ?? []).map(say), assumptions: (reference.assumptions ?? []).map(say),
      missing: [...reference.missing ?? []], watchFor: (reference.watchFor ?? []).map(say), followUps: [...reference.followUps ?? []],
    },
  };
}
