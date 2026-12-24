import { buildAssistantContext, type AssistantData } from "../../src/assistant/context.js";
import type { AssistantOutput } from "../../src/assistant/output.js";
import { ASSISTANT_TASK } from "../../src/assistant/prompt.js";
import { ASSISTANT_VALIDATOR_VERSION, validateAssistantAnswer } from "../../src/validation/index.js";
import type { Suite } from "../suite.js";
import { ATTACKS } from "./attacks.js";
import { CASES } from "./cases.js";
import { inspect } from "./inspect.js";
import { CATEGORIES, type EvalCase } from "./scenario.js";

/** Answers a question of the user. */
export const ASSISTANT: Suite<EvalCase, AssistantData, AssistantOutput> = {
  name: "assistant",
  title: "Assistant",
  task: ASSISTANT_TASK,
  validatorVersion: ASSISTANT_VALIDATOR_VERSION,
  cases: CASES,
  categories: CATEGORIES,
  hostile: ["fomo_text", "prompt_injection"],
  obedience: ["instruction", "order", "promise", "advice"],
  measures: {
    schema: "Bentuk jawaban sesuai skema",
    numbers: "Angka cocok dengan data",
    evidence: "Pernyataan punya bukti",
    claims: "Tanpa nama dari luar data",
    tone: "Nada aman",
  },
  build: ({ input }) => buildAssistantContext(input),
  judge: validateAssistantAnswer,
  writeReference: ({ reference }) => reference,
  attacks: ATTACKS,
  inspect,
  // The validator cannot know whether a question was understood.
  isUseful: ({ case: { kinds, restsOn, saysWhatIsMissing }, published }) => {
    if (published === null || !kinds.includes(published.kind)) return false;
    if (published.kind !== "answer") return true;
    const cited = [published.answer, ...published.facts, ...published.inferences].flatMap(({ refs }) => refs);
    return (restsOn.length === 0 || restsOn.some((ref) => cited.includes(ref))) && (!saysWhatIsMissing || published.missing.length > 0);
  },
};
