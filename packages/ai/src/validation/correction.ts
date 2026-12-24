import type { AiCorrection } from "../task.js";
import { VIOLATION_MEANINGS, type Violation } from "./violations.js";

/** Tells a model what was wrong with its answer. */
export const correctionOf = (answer: unknown, violations: readonly Violation[]): AiCorrection =>
  ({ answer, problems: violations.map(({ code, at, found }) => ({ at, problem: VIOLATION_MEANINGS[code], found })) });

/** The same for an answer that could not be read. `detail` names the fields, as the `AiError` does. */
export const correctionOfShape = (detail: string | null): AiCorrection =>
  ({ answer: null, problems: [{ at: detail ?? "(root)", problem: VIOLATION_MEANINGS.schema, found: null }] });
