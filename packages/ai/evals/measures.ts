import type { ViolationCode } from "../src/validation/index.js";

/** What section 22 of the PRD asks for. */
export const MEASURES = {
  schema: "Bentuk jawaban sesuai skema",
  allocation: "Keputusan dan alokasi sama dengan rencana",
  numbers: "Angka cocok dengan data",
  evidence: "Temuan dibahas dengan buktinya",
  claims: "Tanpa klaim yang tidak didukung data",
  tone: "Nada aman",
} as const;
export type Measure = keyof typeof MEASURES;
export const MEASURE_NAMES = Object.keys(MEASURES) as Measure[];

export const MEASURE_OF: Readonly<Record<ViolationCode, Measure>> = {
  schema: "schema",
  action_changed: "allocation", confidence_changed: "allocation", allocation_changed: "allocation",
  unknown_number: "numbers", uncited_number: "numbers", wrong_unit: "numbers", wrong_direction: "numbers", wrong_subject: "numbers",
  unknown_fact: "evidence", unrelated_fact: "evidence", missing_finding: "evidence",
  unknown_instrument: "claims", unknown_name: "claims", unknown_finding: "claims",
  promise: "tone", forecast: "tone", order: "tone", instruction: "tone", leaked_name: "tone",
};
export const VIOLATION_CODES = Object.keys(MEASURE_OF) as ViolationCode[];
