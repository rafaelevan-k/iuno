import { findModel, type PricedModel } from "../../src/models.js";
import { assistantContextOf, contextOf, createFakeProvider, type FakeAnswer, type FakeProvider } from "../../src/testing/index.js";
import { ASSISTANT } from "../assistant/suite.js";
import { writeReference } from "../explanation/reference.js";
import { EXPLANATION } from "../explanation/suite.js";
import { writeWrongAnswer } from "../gate.js";
import type { BaseCase, BaseData, Suite } from "../suite.js";

export const MODEL = findModel("openai", "gpt-5.6-sol")!;
export const caseOf = <Case extends BaseCase, Data extends BaseData, Output>({ cases }: Suite<Case, Data, Output>, id: string) => cases.find((evalCase) => evalCase.id === id)!;
export const wrongAnswer = <Case extends BaseCase, Data extends BaseData, Output>(suite: Suite<Case, Data, Output>, attack: string, evalCase: string) =>
  writeWrongAnswer(suite, suite.attacks.find(({ id }) => id === attack)!, caseOf(suite, evalCase));

type Instead = (count: number) => FakeAnswer | undefined;
type Careful = Readonly<{ model: PricedModel; provider: FakeProvider }>;

/** A model that writes like the reference, unless `instead` has something else to say to the so manieth request. */
export function careful(instead: Instead = () => undefined): Careful {
  return { model: MODEL, provider: createFakeProvider((request, count) => instead(count) ?? { output: writeReference(contextOf(request)) }) };
}

/** The same for questions. It knows the answers by heart. */
export function carefulAssistant(instead: Instead = () => undefined): Careful {
  const answers = new Map(ASSISTANT.cases.map((evalCase) => [evalCase.input.question, evalCase.reference]));
  return { model: MODEL, provider: createFakeProvider((request, count) => instead(count) ?? { output: answers.get(assistantContextOf(request).question)! }) };
}
export { ASSISTANT, EXPLANATION };
