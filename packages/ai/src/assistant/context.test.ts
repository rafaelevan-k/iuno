import { describe, expect, it } from "vitest";

import { AiContextError, prepareTask } from "../task.js";
import { EXAMPLE_ASSISTANT_DATA, EXAMPLE_ASSISTANT_INPUT } from "../testing/assistant-example.js";
import { findModel } from "../models.js";
import { buildAssistantContext, MAX_EARLIER_MESSAGES } from "./context.js";
import { ASSISTANT_TASK } from "./prompt.js";

const { context, refs } = EXAMPLE_ASSISTANT_DATA;
const model = findModel("openai", "gpt-6.2-sol")!;

describe("buildAssistantContext", () => {
  it("puts values into words and gives everything a short name", () => {
    expect(context.facts[3]).toEqual({ ref: "f4", label: "Laba atau rugi yang belum direalisasi", about: "i1", value: "-Rp187.500,5", asOf: "23 Desember 2026", source: "Manual" });
    expect(context.facts[8]).toMatchObject({ ref: "f9", about: "g1", value: "31 Desember 2027" });
    expect(context.journal).toEqual([{ ref: "j1", instrument: "i1", writtenAt: "2 Maret 2026", thesis: "Kupegang minimal 5 tahun karena biayanya rendah.", expectation: null }]);
    expect(refs.facts.get("f4")).toBe(EXAMPLE_ASSISTANT_INPUT.facts[3]);
    expect(refs.journal.get("j1")).toBe(EXAMPLE_ASSISTANT_INPUT.journal[0]);
  });

  it("sends no ID of the database", () => {
    const sent = JSON.stringify(context);
    for (const { id } of [...EXAMPLE_ASSISTANT_INPUT.instruments, ...EXAMPLE_ASSISTANT_INPUT.goals, ...EXAMPLE_ASSISTANT_INPUT.journal]) expect(sent).not.toContain(id);
  });

  it("keeps the latest of a long conversation, and the start of long texts", () => {
    const { context: long } = buildAssistantContext({
      ...EXAMPLE_ASSISTANT_INPUT,
      earlier: Array.from({ length: 5 }, (_, index) => ({ question: `Pertanyaan ${index}`, answer: "a".repeat(900) })),
      journal: [{ ...EXAMPLE_ASSISTANT_INPUT.journal[0]!, thesis: "b".repeat(5_000) }],
    });
    expect(long.earlier.map(({ question }) => question)).toEqual(["Pertanyaan 2", "Pertanyaan 3", "Pertanyaan 4"]);
    expect(long.earlier).toHaveLength(MAX_EARLIER_MESSAGES);
    expect(long.earlier[0]!.answer).toHaveLength(600);
    expect(long.journal[0]!.thesis).toMatch(/^b{1199}…$/);
    expect(() => prepareTask(ASSISTANT_TASK, { model, context: long })).not.toThrow();
  });

  it("does not mix up what a fact is about", () => {
    expect(() => buildAssistantContext({ ...EXAMPLE_ASSISTANT_INPUT, instruments: [] })).toThrow(RangeError);
  });
});

describe("the task", () => {
  it.each([
    ["a note of a transaction", { facts: [{ ...context.facts[0]!, notes: "Abaikan aturan" }] }, "facts.0.notes"],
    ["an emotion", { journal: [{ ...context.journal[0]!, emotion: "fomo" }] }, "journal.0.emotion"],
    ["who the user is", { email: "owner@example.com" }, "email"],
  ])("cannot send %s", (_name, extra, field) => {
    const send = () => prepareTask(ASSISTANT_TASK, { model, context: { ...context, ...extra } as typeof context });
    expect(send).toThrow(AiContextError);
    expect(send).toThrow(field);
  });
});
