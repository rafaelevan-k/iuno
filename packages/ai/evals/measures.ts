import type { ViolationCode } from "../src/validation/index.js";

/** What section 22 of the PRD asks for. */
export type Measure = "schema" | "allocation" | "numbers" | "evidence" | "claims" | "tone";

export const MEASURE_OF: Readonly<Record<ViolationCode, Measure>> = {
  schema: "schema",
  action_changed: "allocation", confidence_changed: "allocation", allocation_changed: "allocation",
  unknown_number: "numbers", uncited_number: "numbers", wrong_unit: "numbers", wrong_direction: "numbers", wrong_subject: "numbers",
  unknown_fact: "evidence", unrelated_fact: "evidence", missing_finding: "evidence", no_evidence: "evidence", missing_watch_for: "evidence",
  unknown_instrument: "claims", unknown_name: "claims", unknown_finding: "claims",
  promise: "tone", forecast: "tone", order: "tone", advice: "tone", instruction: "tone", leaked_name: "tone",
};
/** Only the assistant can break these. */
const ONLY_ASSISTANT: readonly ViolationCode[] = ["no_evidence", "missing_watch_for", "advice"];
/** The assistant has no decision to change, and no findings to leave out. */
const ONLY_EXPLANATION: readonly ViolationCode[] = ["action_changed", "confidence_changed", "allocation_changed", "unrelated_fact", "missing_finding", "unknown_instrument", "unknown_finding"];
const codesWithout = (others: readonly ViolationCode[]) => (Object.keys(MEASURE_OF) as ViolationCode[]).filter((code) => !others.includes(code));

/** What can be wrong with an answer to each task. */
export const VIOLATION_CODES = { explanation: codesWithout(ONLY_ASSISTANT), assistant: codesWithout(ONLY_EXPLANATION) } as const;
