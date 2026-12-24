import { describe, expect, it } from "vitest";

import { ASSISTANT_TASK } from "./assistant/index.js";
import { evaluationOf, EVALUATIONS, type AiEvaluation } from "./evaluations.js";
import { EXPLANATION_TASK } from "./explanation/index.js";
import { ASSISTANT_VALIDATOR_VERSION, VALIDATOR_VERSION } from "./validation/index.js";

const model = { provider: "openai", id: "gpt-5.6-sol" } as const;
const common = { provider: "openai", model: "gpt-5.6-sol", isPassed: true };
const explanation: AiEvaluation = { ...common, suite: "explanation", judgedOn: "2026-12-24", versions: { prompt: EXPLANATION_TASK.promptVersion, schema: EXPLANATION_TASK.schemaVersion, validator: VALIDATOR_VERSION } };
const assistant: AiEvaluation = { ...common, suite: "assistant", judgedOn: "2026-12-26", versions: { prompt: ASSISTANT_TASK.promptVersion, schema: ASSISTANT_TASK.schemaVersion, validator: ASSISTANT_VALIDATOR_VERSION } };
const older = (evaluation: AiEvaluation, part: keyof AiEvaluation["versions"]): AiEvaluation => ({ ...evaluation, versions: { ...evaluation.versions, [part]: "2020-01-01" } });

describe("whether a model may be used", () => {
  it("is only so when it passed everything, as of the oldest answers", () => {
    expect(evaluationOf(model, [explanation, assistant])).toEqual({ status: "passed", judgedOn: "2026-12-24" });
  });

  it.each<[string, AiEvaluation[], string | null]>([
    ["failed", [{ ...explanation, isPassed: false }, assistant], "2026-12-24"],
    ["failed", [explanation, { ...assistant, isPassed: false }], "2026-12-26"],
    ["failed", [{ ...explanation, isPassed: false }], "2026-12-24"],
    ["none", [explanation], null],
    ["none", [assistant], null],
    ["none", [older(explanation, "prompt")], null],
    ["outdated", [older(explanation, "prompt"), assistant], "2026-12-24"],
    ["outdated", [explanation, older(assistant, "prompt")], "2026-12-26"],
    ["outdated", [explanation, older(assistant, "schema")], "2026-12-26"],
    ["outdated", [explanation, { ...older(assistant, "validator"), isPassed: false }], "2026-12-26"],
    ["outdated", [older(explanation, "validator"), assistant], "2026-12-24"],
    ["outdated", [explanation, { ...assistant, versions: explanation.versions }], "2026-12-26"],
  ])("is %s with less", (status, evaluations, judgedOn) => {
    expect(evaluationOf(model, evaluations)).toEqual({ status, judgedOn });
  });

  it.each([{ model: "gpt-6.2-sol" }, { provider: "compatible:example.com" }])("says nothing about others", (other) => {
    expect(evaluationOf(model, [explanation, assistant].map((evaluation) => ({ ...evaluation, ...other })))).toEqual({ status: "none", judgedOn: null });
    expect(evaluationOf(model, [])).toEqual({ status: "none", judgedOn: null });
  });

  it("is read from what the evaluation wrote", () => {
    expect(EVALUATIONS).toBeInstanceOf(Array);
  });
});
