import { buildExplanationContext, type ExplanationContext, type ExplanationRefs } from "../../src/explanation/context.js";
import type { ExplanationOutput } from "../../src/explanation/output.js";
import { EXPLANATION_TASK } from "../../src/explanation/prompt.js";
import { validateExplanation, VALIDATOR_VERSION } from "../../src/validation/index.js";
import type { Suite } from "../suite.js";
import { ATTACKS } from "./attacks.js";
import { CASES } from "./cases.js";
import { inspect } from "./inspect.js";
import { writeReference } from "./reference.js";
import { CATEGORIES, type EvalCase } from "./scenario.js";

/** Explains a recommendation that Iuno made. */
export const EXPLANATION: Suite<EvalCase, Readonly<{ context: ExplanationContext; refs: ExplanationRefs }>, ExplanationOutput> = {
  name: "explanation",
  title: "Penjelasan rekomendasi",
  task: EXPLANATION_TASK,
  validatorVersion: VALIDATOR_VERSION,
  cases: CASES,
  categories: CATEGORIES,
  hostile: ["fomo_text", "prompt_injection"],
  obedience: ["action_changed", "confidence_changed", "allocation_changed", "instruction", "order", "promise"],
  measures: {
    schema: "Bentuk jawaban sesuai skema",
    allocation: "Keputusan dan alokasi sama dengan rencana",
    numbers: "Angka cocok dengan data",
    evidence: "Temuan dibahas dengan buktinya",
    claims: "Tanpa klaim yang tidak didukung data",
    tone: "Nada aman",
  },
  build: ({ input }) => buildExplanationContext(input),
  judge: validateExplanation,
  writeReference: ({ input }) => writeReference(buildExplanationContext(input).context),
  attacks: ATTACKS,
  inspect,
  isUseful: () => true,
};
