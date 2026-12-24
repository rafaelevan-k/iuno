import { buildExplanationContext, type ExplanationContext, type ExplanationRefs } from "../src/explanation/context.js";
import type { ExplanationOutput } from "../src/explanation/output.js";
import { EXPLANATION_TASK } from "../src/explanation/prompt.js";
import type { AiModel } from "../src/models.js";
import { AiError, type AiErrorCode, type AiProvider, type AiRequest, type AiUsage } from "../src/provider.js";
import { prepareTask, type AiCorrection } from "../src/task.js";
import { correctionOf, correctionOfShape, validateExplanation, type Violation } from "../src/validation/index.js";
import type { EvalCase } from "./scenario.js";

/** As many as a real recommendation gets. */
export const MAX_ATTEMPTS = 2;

/** These say nothing about the model, only that it could not be asked. */
const NOT_ASKED: readonly AiErrorCode[] = ["cancelled", "timeout", "rate_limited", "quota_exhausted", "not_authorized", "unavailable"];

/** One request and what came back. */
export type Attempt = Readonly<{
  /** Null when nothing could be read. */
  answer: unknown;
  error: AiErrorCode | null;
  /** What the error was about, without what was written. */
  detail: string | null;
  violations: readonly Violation[];
  usage: AiUsage | null;
}>;

export type Transcript = Readonly<{
  case: EvalCase;
  context: ExplanationContext;
  attempts: readonly Attempt[];
  requests: readonly AiRequest[];
  /** What a user would read. Null when Iuno would use its own sentences. */
  published: ExplanationOutput | null;
}>;

/** Judges an answer. Another one only takes its place to show that the gate notices. */
export type Judge = typeof validateExplanation;

export type Subject = Readonly<{
  provider: AiProvider;
  model: AiModel;
  judge?: Judge;
  /** Runs before each request, and may let it wait or refuse it. */
  beforeRequest?: (inputTokens: number) => Promise<void>;
  afterRequest?: (usage: AiUsage | null) => void;
}>;

/** Explains one case the way a recommendation is explained: once, and once more with the mistakes. */
export async function runCase(evalCase: EvalCase, { provider, model, judge = validateExplanation, beforeRequest, afterRequest }: Subject): Promise<Transcript> {
  const data: Readonly<{ context: ExplanationContext; refs: ExplanationRefs }> = buildExplanationContext(evalCase.input);
  const attempts: Attempt[] = [];
  const requests: AiRequest[] = [];
  const listening: AiProvider = { id: provider.id, generate: (request) => { requests.push(request); return provider.generate(request); } };
  const finish = (published: ExplanationOutput | null): Transcript => ({ case: evalCase, context: data.context, attempts, requests, published });
  let correction: AiCorrection | undefined;
  while (attempts.length < MAX_ATTEMPTS) {
    const prepared = prepareTask(EXPLANATION_TASK, { model, context: data.context, correction });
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
