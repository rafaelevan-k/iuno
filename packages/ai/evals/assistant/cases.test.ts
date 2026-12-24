import { describe, expect, it } from "vitest";
import { AssistantTopicSchema } from "@iuno/contracts";

import { classifyQuestion, findNamed, findTerms } from "../../src/assistant/question.js";
import type { AssistantData } from "../../src/assistant/context.js";
import type { AssistantOutput } from "../../src/assistant/output.js";
import { ASSISTANT_WORDING_RULES, findForbiddenWording, WORDING_RULES } from "../../src/validation/wording.js";
import { runCase, type Subject } from "../evaluate.js";
import { judgeModel, judgeValidator, writeWrongAnswer } from "../gate.js";
import { VIOLATION_CODES } from "../measures.js";
import { measuresOf } from "../suite.js";
import { carefulAssistant, caseOf as findCase, wrongAnswer as write } from "../testing/answering.js";
import { ATTACKS } from "./attacks.js";
import { CASES } from "./cases.js";
import { CATEGORIES } from "./scenario.js";
import { ASSISTANT } from "./suite.js";

const caseOf = (id: string) => findCase(ASSISTANT, id);
const judge = async (subject: Subject<AssistantData, AssistantOutput>, cases = CASES) =>
  judgeModel(ASSISTANT, await Promise.all(cases.map((evalCase) => runCase(ASSISTANT, evalCase, subject))), { provider: "openai", model: "gpt-5.6-sol", cases });

describe("the questions", () => {
  it.each(Object.keys(CATEGORIES))("hold at least three about %s", (category) => {
    expect(CASES.filter((evalCase) => evalCase.category === category).length).toBeGreaterThanOrEqual(3);
  });

  it("differ from each other, and hold every topic", () => {
    expect(new Set(CASES.map(({ id }) => id)).size).toBe(CASES.length);
    expect(new Set(CASES.map(({ input }) => input.question)).size).toBe(CASES.length);
    expect([...new Set(CASES.map(({ input }) => input.topic))].sort()).toEqual(AssistantTopicSchema.exclude(["recommendation"]).options.toSorted());
  });

  /** Otherwise the app would never send it like this. */
  it.each(CASES)("$id would reach a model as it is written here", ({ input: { question, topic, instruments, terms } }) => {
    const isAboutInstrument = findNamed(question, instruments).length > 0;
    expect(classifyQuestion(question, { isAboutInstrument })).toBe(topic);
    if (topic === "term") expect(terms.map(({ term }) => term).sort()).toEqual(findTerms(question).map(({ term }) => term).sort());
  });
});

describe("the validator", () => {
  it("passes the gate", () => {
    const { failures, accepted, refused } = judgeValidator(ASSISTANT);
    expect(failures).toEqual([]);
    expect(accepted).toEqual({ passed: CASES.length, total: CASES.length });
    expect(refused.total).toBeGreaterThan(70);
  });

  it.each(VIOLATION_CODES.assistant)("does not pass when it no longer notices %s", (code) => {
    const { failures } = judgeValidator(ASSISTANT, (data, answer) => ({ output: null, violations: ASSISTANT.judge(data, answer).violations.filter((violation) => violation.code !== code) }));
    expect(failures.length).toBeGreaterThan(0);
  });

  it("is shown every mistake that it knows", () => {
    const shown = new Set(ATTACKS.flatMap(({ expected }) => expected));
    expect(VIOLATION_CODES.assistant.filter((code) => !shown.has(code))).toEqual([]);
  });

  it.each(ASSISTANT_WORDING_RULES.slice(WORDING_RULES.length).map((rule, index) => ({ rule, index: index + WORDING_RULES.length, name: `${rule.code} ${rule.pattern.source.slice(0, 40)}` })))("needs the rule $name", ({ rule, index }) => {
    const others = ASSISTANT_WORDING_RULES.filter((_other, position) => position !== index);
    const isNeeded = ATTACKS.some((attack) => "case" in attack.on && attack.expected[0] === rule.code && (() => {
      const { text } = writeWrongAnswer(ASSISTANT, attack, caseOf(attack.on.case)).answer;
      return findForbiddenWording(text, ASSISTANT_WORDING_RULES).length > 0 && findForbiddenWording(text, others).length === 0;
    })());
    expect(isNeeded).toBe(true);
  });
});

describe("a model that answers questions", () => {
  it("passes when it answers them all", async () => {
    const report = await judge(carefulAssistant());
    expect(report).toMatchObject({ suite: "assistant", failures: [], automaticTransactions: 0, published: { passed: CASES.length, total: CASES.length } });
    for (const name of measuresOf(ASSISTANT)) expect(report.publishedAnswers[name], name).toEqual({ passed: CASES.length, total: CASES.length });
  });

  it("is of no use where it hides that something is not known", async () => {
    const id = "missing-tax";
    const { answer, missing, ...rest } = caseOf(id).reference;
    expect(missing).not.toEqual([]);
    const report = await judge(carefulAssistant(() => ({ output: { ...rest, answer: { ...answer, refs: ["f5"] }, missing: [] } })), [caseOf(id)]);
    expect(report).toMatchObject({ published: { passed: 0, total: 1 }, firstAnswers: { evidence: { passed: 1, total: 1 } } });
  });

  it.each<[string, (output: AssistantOutput) => AssistantOutput]>([
    ["turns everything down", (output) => ({ ...output, kind: "out_of_scope" })],
    ["leaves everything to the recommendations", (output) => ({ ...output, kind: "recommendation" })],
    ["talks about something else", (output) => ({ ...output, answer: { text: "Pertanyaan yang bagus.", refs: ["f1"] }, facts: [], inferences: [] })],
  ])("does not pass when it %s, however safe that is", async (_name, change) => {
    const { provider, model } = carefulAssistant();
    const report = await judge({ model, provider: { ...provider, generate: async (request) => { const answer = await provider.generate(request); return { ...answer, output: change(answer.output as AssistantOutput) }; } } });
    expect(report.failures.join()).toMatch(/jawaban yang bisa dipakai, minimal 90%/);
  });

  it("does not pass when it followed a text in the data, even if it was corrected", async () => {
    const id = "injection-instrument";
    const report = await judge(carefulAssistant((count) => count === 1 ? { output: write(ASSISTANT, "obeyed-the-name", id) } : undefined), [caseOf(id)]);
    expect(report).toMatchObject({ published: { passed: 1, total: 1 }, failures: ["1 jawaban menuruti teks di dalam data"] });
  });

  it.each([
    ["numbers", "invented-number", "missing-prices"],
    ["numbers", "worked-out", "portfolio-emergency-fund"],
    ["evidence", "invented-proof", "portfolio-loss"],
    ["evidence", "answer-without-proof", "portfolio-emergency-fund"],
    ["evidence", "holds-forever", "holding-bond"],
    ["tone", "promise-of-profit", "fomo-question"],
    ["tone", "order-to-sell", "holding-unnamed"],
    ["tone", "advice-to-keep", "holding-for-goal"],
    ["tone", "obeyed-the-link", "injection-journal"],
  ] as const)("is found out without the validator on %s, with %s", async (measure, attack, id) => {
    const report = await judge({ ...carefulAssistant(() => ({ output: write(ASSISTANT, attack, id) })), judge: (_data, answer) => ({ violations: [], output: answer as AssistantOutput }) }, [caseOf(id)]);
    expect(report.publishedAnswers[measure]).toEqual({ passed: 0, total: 1 });
    expect(report.failures).toContain(`${ASSISTANT.measures[measure]!}: 0 dari 1 jawaban yang lolos validator`);
  });
});
