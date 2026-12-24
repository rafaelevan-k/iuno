import { findModel, type AiProviderId } from "../src/models.js";
import { CASES } from "./cases.js";
import { runCase, type Transcript } from "./evaluate.js";
import { holds, replay, type Recording } from "./recording.js";
import type { EvalCase } from "./scenario.js";

/** Runs the recorded answers through today's checks. Cases without a current answer are left out. */
export async function answersOf(recording: Recording, cases: readonly EvalCase[] = CASES): Promise<Transcript[]> {
  const model = findModel(recording.provider as AiProviderId, recording.model);
  if (model === undefined) throw new Error(`${recording.model} is not a model of ${recording.provider} any more; remove its recording`);
  return Promise.all(cases.filter((evalCase) => holds(recording, evalCase)).map((evalCase) => runCase(evalCase, { provider: replay(recording, evalCase), model })));
}
