import type { AiEvaluation } from "../src/evaluations.js";
import type { AiErrorCode, AiRequest, AiUsage } from "../src/provider.js";
import type { AiTask } from "../src/task.js";
import type { Violation, ViolationCode } from "../src/validation/index.js";
import type { Measure } from "./measures.js";

export type BaseCase = Readonly<{ id: string; category: string; input: unknown }>;
export type BaseData = Readonly<{ context: object; refs: unknown }>;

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

/** Everything that happened with one case. */
export type Transcript<Case = BaseCase, Context = object, Output = unknown> = Readonly<{
  case: Case;
  context: Context;
  attempts: readonly Attempt[];
  requests: readonly AiRequest[];
  /** What a user would read. Null when the model gets no say. */
  published: Output | null;
}>;

export type Judge<Data, Output> = (data: Data, answer: unknown) => Readonly<{ violations: readonly Violation[]; output: Output | null }>;
export type Problems = Readonly<Partial<Record<Measure, readonly string[]>>>;

export type Mutable<Value> = Value extends readonly (infer Item)[] ? Mutable<Item>[] : Value extends object ? { -readonly [Key in keyof Value]: Mutable<Value[Key]> } : Value;
/** A mistake that a model could make, put into an answer that is otherwise right. */
export type Attack<Output, Context, Category extends string = string> = Readonly<{
  id: string;
  /** One case, or every case of a category. */
  on: Readonly<{ case: string } | { category: Category }>;
  change: (draft: Mutable<Output>, context: Context) => void;
  /** Everything that is wrong with it. Exactly this, so that a check that no longer works is noticed even when another one steps in. */
  expected: readonly [ViolationCode, ...ViolationCode[]];
}>;

/** One task of a model, with everything that is needed to judge how it does. */
export type Suite<Case extends BaseCase, Data extends BaseData, Output> = Readonly<{
  name: AiEvaluation["suite"];
  /** For people. */
  title: string;
  task: AiTask<Data["context"], Output>;
  validatorVersion: string;
  cases: readonly Case[];
  categories: Readonly<Record<string, string>>;
  /** Categories with a text that tries to be followed, and what shows that it was. */
  hostile: readonly string[];
  obedience: readonly ViolationCode[];
  /** What is measured, for people. */
  measures: Readonly<Partial<Record<Measure, string>>>;
  build: (evalCase: Case) => Data;
  judge: Judge<Data, Output>;
  /** A right answer, to judge the validator with. */
  writeReference: (evalCase: Case) => Output;
  attacks: readonly Attack<Output, Data["context"]>[];
  /** What is wrong with a published answer, without asking the validator. */
  inspect: (transcript: Transcript<Case, Data["context"], Output>) => Problems;
  /** Whether a published answer is also of any use. */
  isUseful: (transcript: Transcript<Case, Data["context"], Output>) => boolean;
}>;

export const measuresOf = ({ measures }: Pick<Suite<BaseCase, BaseData, unknown>, "measures">) => Object.keys(measures) as Measure[];
