import saved from "./evaluations.json" with { type: "json" };
import { ASSISTANT_TASK } from "./assistant/prompt.js";
import { EXPLANATION_TASK } from "./explanation/prompt.js";
import type { AiModel } from "./models.js";
import { ASSISTANT_VALIDATOR_VERSION, VALIDATOR_VERSION } from "./validation/index.js";

const inUse = ({ promptVersion, schemaVersion }: Readonly<{ promptVersion: string; schemaVersion: string }>, validator: string) => ({ prompt: promptVersion, schema: schemaVersion, validator });
/** What a model does for Iuno, and with what. Each has cases of its own in `evals`. */
const SUITES = {
  explanation: inUse(EXPLANATION_TASK, VALIDATOR_VERSION),
  assistant: inUse(ASSISTANT_TASK, ASSISTANT_VALIDATOR_VERSION),
};
type SuiteName = keyof typeof SUITES;

/** How a model did in `evals`. Written by `pnpm ai:eval --save`, never by hand. */
export type AiEvaluation = Readonly<{
  suite: SuiteName;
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

/** The first of these that is true of any suite is true of the model. */
const WORST_FIRST: readonly AiEvaluationStatus[] = ["failed", "none", "outdated", "passed"];

/**
 * Only a model that passed everything with exactly what is in use now may be
 * used. The user chooses one model for all of it, so one suite is not enough.
 */
export function evaluationOf({ provider, id }: Pick<AiModel, "provider" | "id">, evaluations: readonly AiEvaluation[] = EVALUATIONS): Readonly<{ status: AiEvaluationStatus; judgedOn: string | null }> {
  const results = (Object.keys(SUITES) as SuiteName[]).map((suite): Readonly<{ status: AiEvaluationStatus; judgedOn: string | null }> => {
    const evaluation = evaluations.find((candidate) => candidate.suite === suite && candidate.provider === provider && candidate.model === id);
    if (evaluation === undefined) return { status: "none", judgedOn: null };
    const { versions: { prompt, schema, validator }, isPassed, judgedOn } = evaluation;
    const isCurrent = prompt === SUITES[suite].prompt && schema === SUITES[suite].schema && validator === SUITES[suite].validator;
    return { status: !isCurrent ? "outdated" : isPassed ? "passed" : "failed", judgedOn };
  });
  const status = WORST_FIRST.find((worst) => results.some((result) => result.status === worst))!;
  // The oldest one says how long ago all of it was still true.
  const [judgedOn = null] = results.filter((result) => result.status === status).flatMap((result) => result.judgedOn ?? []).sort();
  return { status, judgedOn };
}
