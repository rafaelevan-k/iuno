import { findModel, type AiProviderId } from "../src/models.js";
import { runCase } from "./evaluate.js";
import { holds, replay, type Recording } from "./recording.js";
import type { BaseCase, BaseData, Suite, Transcript } from "./suite.js";

/** Runs the recorded answers through today's checks. Cases without a current answer are left out. */
export async function answersOf<Case extends BaseCase, Data extends BaseData, Output>(suite: Suite<Case, Data, Output>, recording: Recording): Promise<Transcript<Case, Data["context"], Output>[]> {
  const model = findModel(recording.provider as AiProviderId, recording.model);
  if (model === undefined) throw new Error(`${recording.model} is not a model of ${recording.provider} any more; remove its recording`);
  return Promise.all(suite.cases.filter((evalCase) => holds(suite, recording, evalCase)).map((evalCase) => runCase(suite, evalCase, { provider: replay(recording, evalCase), model })));
}
