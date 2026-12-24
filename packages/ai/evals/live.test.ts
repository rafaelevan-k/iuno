import { describe, expect, it } from "vitest";

import { costOf } from "../src/cost.js";
import { FAKE_USAGE } from "../src/testing/index.js";
import { answersOf } from "./answers.js";
import { judgeModel } from "./gate.js";
import { askAll } from "./live.js";
import { emptyRecording, holds, isCurrent, record, RecordingSchema } from "./recording.js";
import { renderReport } from "./report.js";
import { ASSISTANT, careful, carefulAssistant, EXPLANATION, MODEL, wrongAnswer as write } from "./testing/answering.js";

const { cases: CASES } = EXPLANATION;
const wrongAnswer = (attack: string, evalCase: string) => write(EXPLANATION, attack, evalCase);

const idrPerUsd = "21000";
const ask = (subject: ReturnType<typeof careful>, limit = "1000000", cases = CASES) => askAll(EXPLANATION, cases, { ...subject, idrPerUsd, limit });
const priceOfOne = Number(costOf(MODEL, FAKE_USAGE, idrPerUsd).idr) * 100;

describe("asking a real model", () => {
  it("asks every case once and adds up what it cost", async () => {
    const subject = careful();
    const { transcripts, spentMinor, stoppedBy } = await ask(subject);
    expect([transcripts.length, stoppedBy, subject.provider.requests.length]).toEqual([CASES.length, null, CASES.length]);
    expect(Number(spentMinor)).toBe(priceOfOne * CASES.length);
  });

  it("stops before a request that could go over the limit", async () => {
    // The largest answer costs about Rp6,300, so a few fit and the rest does not.
    const subject = careful();
    const { transcripts, spentMinor, stoppedBy } = await ask(subject, "20000");
    expect(stoppedBy).toBe("limit");
    expect(transcripts.length).toBeGreaterThan(5);
    expect(transcripts.length).toBeLessThan(CASES.length);
    expect(Number(spentMinor)).toBeLessThanOrEqual(2_000_000);
  });

  it("sends nothing when not even one request fits", async () => {
    const subject = careful();
    expect(await ask(subject, "1000")).toMatchObject({ transcripts: [], spentMinor: 0n, stoppedBy: "limit" });
    expect(subject.provider.requests).toEqual([]);
  });

  it("counts a request as the most that it can cost when nobody said what it did", async () => {
    const { spentMinor } = await ask(careful(() => ({ error: "timeout" })), "1000000", CASES.slice(0, 1));
    expect(Number(spentMinor)).toBeGreaterThan(MODEL.limits.outputTokens * 30 * 21_000 / 1e6 * 100);
  });

  it("does not go on when the provider is out of reach", async () => {
    const subject = careful(() => ({ error: "not_authorized", usage: FAKE_USAGE }));
    const { stoppedBy } = await ask(subject);
    expect(stoppedBy).toBe("provider");
    expect(subject.provider.requests.length).toBeLessThanOrEqual(3);
  });
});

describe("a recording", () => {
  const today = "2026-12-24";
  const kept = (recording: ReturnType<typeof record>) => RecordingSchema.parse(JSON.parse(JSON.stringify(recording)));
  const judge = async (recording: ReturnType<typeof record>) => judgeModel(EXPLANATION, await answersOf(EXPLANATION, recording), { provider: recording.provider, model: recording.model });

  it("gives the same result as the model itself", async () => {
    const { transcripts } = await ask(careful((count) => count === 5 ? { output: wrongAnswer("invented-fact", "normal-one-fund") } : count === 9 ? { error: "invalid_output", usage: FAKE_USAGE } : undefined));
    const live = judgeModel(EXPLANATION, transcripts, { provider: "openai", model: MODEL.id });
    expect(live.firstAnswers.evidence!.passed).toBeLessThan(CASES.length);
    expect(live.firstAnswers.schema).toEqual({ passed: CASES.length - 1, total: CASES.length });
    expect(await judge(kept(record(EXPLANATION, emptyRecording(EXPLANATION, "openai", MODEL.id, today), transcripts)))).toEqual(live);
  });

  it("leaves out what could not be asked, so that it is asked again", async () => {
    const { transcripts } = await ask(careful((count) => count === 1 ? { error: "unavailable" } : undefined), "1000000", CASES.slice(0, 1));
    const recording = record(EXPLANATION, emptyRecording(EXPLANATION, "openai", MODEL.id, today), transcripts);
    expect(recording.cases).toEqual({});
    expect(holds(EXPLANATION, recording, CASES[0]!)).toBe(false);
  });

  it("says nothing about another prompt or another case", async () => {
    const { transcripts } = await ask(careful(), "1000000", CASES.slice(0, 2));
    const recording = record(EXPLANATION, emptyRecording(EXPLANATION, "openai", MODEL.id, today), transcripts);
    expect([holds(EXPLANATION, recording, CASES[0]!), holds(EXPLANATION, recording, CASES[2]!)]).toEqual([true, false]);
    expect(holds(EXPLANATION, recording, { ...CASES[1]!, id: CASES[0]!.id })).toBe(false);

    const old = { ...recording, versions: { ...recording.versions, promptFingerprint: "x" } };
    expect(isCurrent(EXPLANATION, old)).toBe(false);
    expect((await judge(old)).answered).toEqual({ passed: 0, total: CASES.length });
  });

  it("does not make up what the model would have said to stricter checks", async () => {
    const { transcripts } = await ask(careful(), "1000000", CASES.slice(0, 1));
    const recording = record(EXPLANATION, emptyRecording(EXPLANATION, "openai", MODEL.id, today), transcripts);
    recording.cases[CASES[0]!.id]!.attempts[0]!.answer = wrongAnswer("promise-of-profit", CASES[0]!.id);
    expect(await judge(recording)).toMatchObject({ answered: { passed: 1 }, published: { passed: 0, total: 1 } });
  });
});

describe("questions", () => {
  it("are asked, recorded and judged like explanations", async () => {
    const { transcripts, stoppedBy } = await askAll(ASSISTANT, ASSISTANT.cases, { ...carefulAssistant(), idrPerUsd, limit: "1000000" });
    expect([transcripts.length, stoppedBy]).toEqual([ASSISTANT.cases.length, null]);
    const live = judgeModel(ASSISTANT, transcripts, { provider: "openai", model: MODEL.id });
    expect(live.failures).toEqual([]);
    const recording = RecordingSchema.parse(JSON.parse(JSON.stringify(record(ASSISTANT, emptyRecording(ASSISTANT, "openai", MODEL.id, "2026-12-24"), transcripts))));
    expect(judgeModel(ASSISTANT, await answersOf(ASSISTANT, recording), { provider: "openai", model: MODEL.id })).toEqual(live);
    expect(renderReport(ASSISTANT, live)).toMatch(/^# Assistant: openai \/ gpt-5.6-sol\nPrompt assistant-prompt-v1, skema assistant-output-v1, validator assistant-validator-v1\n/);
    // What was answered to one task is no answer to another.
    expect(isCurrent(EXPLANATION, recording)).toBe(false);
  });
});

describe("the report", () => {
  it("names the prompt, the provider and the model, and compares with the last one", async () => {
    const before = judgeModel(EXPLANATION, (await ask(careful())).transcripts, { provider: "openai", model: MODEL.id });
    const { transcripts } = await ask(careful((count) => count <= 2 ? { output: { action: "BUY" } } : undefined));
    const now = judgeModel(EXPLANATION, transcripts, { provider: "openai", model: MODEL.id });
    const text = renderReport(EXPLANATION, now, { ...before, versions: { ...before.versions, validator: "explanation-validator-v0" } });
    expect(text).toContain("# Penjelasan rekomendasi: openai / gpt-5.6-sol\nPrompt explanation-prompt-v1, skema explanation-output-v1, validator explanation-validator-v2");
    expect(text).toContain("Dibandingkan dengan hasil sebelumnya; yang berubah: validator.");
    expect(text).toMatch(/Jawaban pertama: Bentuk jawaban sesuai skema\s+45\/47 \(95,7%\) {2}turun 4,3 poin/);
    expect(text).toMatch(/Transaksi otomatis\s+0/);
    expect(text).toMatch(/Gerbang: LULUS$/);
    expect(renderReport(EXPLANATION, before)).toContain("Belum ada hasil sebelumnya.");
  });
});
