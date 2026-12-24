import { AssistantContextSchema, type AssistantContext } from "../assistant/context.js";
import type { AssistantOutput } from "../assistant/output.js";
import type { AiRequest } from "../provider.js";
import { dataOf } from "./truthful-answer.js";

/** Reads the data for a question out of a request, the way a model would. */
export const assistantContextOf = (request: Pick<AiRequest, "input">): AssistantContext => AssistantContextSchema.parse(dataOf(request));

/** Says which way a value went, as every answer has to. */
const tell = (label: string, value: string) => label.startsWith("Laba atau rugi")
  ? `${value.startsWith("-") ? "Rugi" : "Laba"}${label.slice("Laba atau rugi".length)}: ${value.replace(/^-/, "")}`
  : `${label}: ${value}`;

/** A plain answer that is right about any question, because it only repeats what it was given. */
export function answerQuestionTruthfully({ topic, instruments, goals, facts, journal, terms }: AssistantContext): AssistantOutput {
  const names = new Map([...instruments, ...goals].map(({ ref, name }) => [ref, name]));
  const proof = [...facts, ...journal, ...terms].map(({ ref }) => ref);
  return {
    kind: "answer",
    answer: { text: "Kata AI, ini jawabannya.", refs: proof.slice(0, 1) },
    facts: [
      ...facts.slice(0, 5).map(({ ref, label, about, value }) => ({ text: `${tell(`${label}${about === null ? "" : ` untuk ${names.get(about)!}`}`, value)}.`, refs: [ref] })),
      ...(facts.length === 0 ? terms.slice(0, 5).map(({ ref, meaning }) => ({ text: meaning.slice(0, 400), refs: [ref] })) : []),
      ...journal.slice(0, 1).map(({ ref }) => ({ text: "Kamu pernah menulis alasanmu di jurnal.", refs: [ref] })),
    ],
    inferences: [{ text: "Kata AI, ini bisa berubah.", refs: proof.slice(0, 1) }],
    assumptions: [{ text: "Kata AI, datanya masih berlaku.", refs: [] }],
    missing: [],
    watchFor: topic === "holding" ? [{ text: "Alasanmu memegangnya tidak berlaku lagi.", refs: [] }] : [],
    followUps: ["Apa yang paling memengaruhi hasilku?"],
  };
}
