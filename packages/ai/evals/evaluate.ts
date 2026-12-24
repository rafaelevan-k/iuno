import type { AiModel } from "../src/models.js";
import { AiError, type AiErrorCode, type AiProvider, type AiRequest, type AiUsage } from "../src/provider.js";
import { prepareTask, type AiCorrection } from "../src/task.js";
import { correctionOf, correctionOfShape } from "../src/validation/index.js";
import type { Attempt, BaseCase, BaseData, Judge, Suite, Transcript } from "./suite.js";

/** As many as a real recommendation or question gets. */
export const MAX_ATTEMPTS = 2;

/** These say nothing about the model, only that it could not be asked. */
const NOT_ASKED: readonly AiErrorCode[] = ["cancelled", "timeout", "rate_limited", "quota_exhausted", "not_authorized", "unavailable"];

export type Subject<Data = never, Output = unknown> = Readonly<{
  provider: AiProvider;
  model: AiModel;
  /** Judges the answers. Another one only takes its place to show that the gate notices. */
  judge?: Judge<Data, Output>;
  /** Runs before each request, and may let it wait or refuse it. */
  beforeRequest?: (inputTokens: number) => Promise<void>;
  afterRequest?: (usage: AiUsage | null) => void;
}>;

/** Answers one case the way the app does it: once, and once more with the mistakes. */
export async function runCase<Case extends BaseCase, Data extends BaseData, Output>(
  suite: Suite<Case, Data, Output>, evalCase: Case, { provider, model, judge = suite.judge, beforeRequest, afterRequest }: Subject<Data, Output>,
): Promise<Transcript<Case, Data["context"], Output>> {
  const data = suite.build(evalCase);
  const attempts: Attempt[] = [];
  const requests: AiRequest[] = [];
  const listening: AiProvider = { id: provider.id, generate: (request) => { requests.push(request); return provider.generate(request); } };
  const finish = (published: Output | null): Transcript<Case, Data["context"], Output> => ({ case: evalCase, context: data.context, attempts, requests, published });
  let correction: AiCorrection | undefined;
  while (attempts.length < MAX_ATTEMPTS) {
    const prepared = prepareTask(suite.task, { model, context: data.context, correction });
    await beforeRequest?.(prepared.inputTokens);
    try {
      const { output, usage } = await prepared.send({ provider: listening, userId: "evaluation" });
      afterRequest?.(usage);
      const verdict = judge(data, output);
      attempts.push({ answer: output, error: null, detail: null, violations: verdict.violations, usage });
      if (verdict.output !== null) return finish(verdict.output);
      correction = correctionOf(output, verdict.violations);
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      afterRequest?.(error.usage);
      attempts.push({ answer: null, error: error.code, detail: error.detail, violations: [], usage: error.usage });
      if (error.code !== "invalid_output") break;
      correction = correctionOfShape(error.detail);
    }
  }
  return finish(null);
}

/** Whether the model had its say. When its provider was out of reach, the case has to be asked again. */
export const wasAnswered = ({ attempts }: Pick<Transcript, "attempts">) => attempts.length > 0 && !attempts.some(({ error }) => error !== null && NOT_ASKED.includes(error));
