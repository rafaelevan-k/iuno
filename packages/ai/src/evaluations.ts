import saved from "./evaluations.json" with { type: "json" };
import { EXPLANATION_TASK } from "./explanation/prompt.js";
import type { AiModel } from "./models.js";
import { VALIDATOR_VERSION } from "./validation/index.js";

/** How a model did in `evals`. Written by `pnpm ai:eval --save`, never by hand. */
export type AiEvaluation = Readonly<{
  provider: string;
  model: string;
  /** The day of its answers. */
  judgedOn: string;
  isPassed: boolean;
  versions: Readonly<{ prompt: string; schema: string; validator: string }>;
}>;

export type AiEvaluationStatus =
  | "passed"
  | "failed"
  /** It was judged with another prompt, schema or validator than the ones in use. */
  | "outdated"
  | "none";

export const EVALUATIONS = saved as readonly AiEvaluation[];

/** Only a model that passed with exactly what is in use now may explain anything. */
export function evaluationOf({ provider, id }: Pick<AiModel, "provider" | "id">, evaluations: readonly AiEvaluation[] = EVALUATIONS): Readonly<{ status: AiEvaluationStatus; judgedOn: string | null }> {
  const evaluation = evaluations.find((candidate) => candidate.provider === provider && candidate.model === id);
  if (evaluation === undefined) return { status: "none", judgedOn: null };
  const { versions: { prompt, schema, validator }, isPassed, judgedOn } = evaluation;
  const isCurrent = prompt === EXPLANATION_TASK.promptVersion && schema === EXPLANATION_TASK.schemaVersion && validator === VALIDATOR_VERSION;
  return { status: !isCurrent ? "outdated" : isPassed ? "passed" : "failed", judgedOn };
}
