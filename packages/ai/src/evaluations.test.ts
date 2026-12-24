import { describe, expect, it } from "vitest";

import { evaluationOf, EVALUATIONS, type AiEvaluation } from "./evaluations.js";
import { EXPLANATION_TASK } from "./explanation/index.js";
import { VALIDATOR_VERSION } from "./validation/index.js";

const model = { provider: "openai", id: "gpt-5.6-sol" } as const;
const versions = { prompt: EXPLANATION_TASK.promptVersion, schema: EXPLANATION_TASK.schemaVersion, validator: VALIDATOR_VERSION };
const judged = (changes: Partial<AiEvaluation> = {}): AiEvaluation[] => [{ provider: "openai", model: "gpt-5.6-sol", judgedOn: "2026-12-24", isPassed: true, versions, ...changes }];

describe("whether a model may explain", () => {
  it.each([
    ["passed", judged()],
    ["failed", judged({ isPassed: false })],
    ["outdated", judged({ versions: { ...versions, prompt: "2020-01-01" } })],
    ["outdated", judged({ versions: { ...versions, schema: "2020-01-01" } })],
    ["outdated", judged({ versions: { ...versions, validator: "2020-01-01" }, isPassed: false })],
  ] as const)("is %s", (status, evaluations) => {
    expect(evaluationOf(model, evaluations)).toEqual({ status, judgedOn: "2026-12-24" });
  });

  it.each([[judged({ model: "gpt-6.2-sol" })], [judged({ provider: "compatible:example.com" })], [[]]])("is unknown when only others were judged", (evaluations) => {
    expect(evaluationOf(model, evaluations)).toEqual({ status: "none", judgedOn: null });
  });

  it("is read from what the evaluation wrote", () => {
    expect(EVALUATIONS).toBeInstanceOf(Array);
  });
});
