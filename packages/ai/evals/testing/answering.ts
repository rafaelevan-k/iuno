import { findModel, type PricedModel } from "../../src/models.js";
import { contextOf, createFakeProvider, type FakeAnswer, type FakeProvider } from "../../src/testing/index.js";
import { ATTACKS } from "../attacks.js";
import { CASES } from "../cases.js";
import type { Subject } from "../evaluate.js";
import { writeWrongAnswer } from "../gate.js";
import { writeReference } from "../reference.js";

export const MODEL = findModel("openai", "gpt-5.6-sol")!;
export const caseOf = (id: string) => CASES.find((evalCase) => evalCase.id === id)!;
export const wrongAnswer = (attack: string, evalCase: string) => writeWrongAnswer(ATTACKS.find(({ id }) => id === attack)!, caseOf(evalCase));

/** A model that writes like the reference, unless `instead` has something else to say to the so manieth request. */
export function careful(instead: (count: number) => FakeAnswer | undefined = () => undefined): Subject & { model: PricedModel; provider: FakeProvider } {
  return { model: MODEL, provider: createFakeProvider((request, count) => instead(count) ?? { output: writeReference(contextOf(request)) }) };
}
