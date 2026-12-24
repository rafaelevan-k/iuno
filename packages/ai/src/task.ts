import { z } from "zod";

import { toJsonSchema } from "./json-schema.js";
import type { AiModel } from "./models.js";
import { AiError, type AiProvider, type AiResponse } from "./provider.js";
import { pseudonymOf } from "./pseudonym.js";

/** One kind of question to a model. A new version is needed for every change, however small. */
export type AiTask<Context, Output> = Readonly<{
  /** Letters, digits and underscores. */
  name: string;
  promptVersion: string;
  schemaVersion: string;
  instructions: string;
  /** The list of everything that may be sent. */
  context: z.ZodType<Context>;
  output: z.ZodType<Output>;
}>;

/** Something was about to be sent that is not on the list. */
export class AiContextError extends Error {
  constructor(readonly fields: readonly string[]) {
    super(`This may not be sent to an AI provider: ${fields.join(", ")}`);
    this.name = "AiContextError";
  }
}

/** What was wrong with an earlier answer to the same question. */
export type AiCorrection = Readonly<{
  /** Null when it could not even be read. */
  answer: unknown;
  problems: readonly Readonly<{ at: string; problem: string; found: string | null }>[];
}>;

/** Checked and ready to go, but not sent yet, so that its cost can be judged first. */
export type PreparedTask<Output> = Readonly<{
  model: AiModel;
  /** At least as many as it will be charged for. */
  inputTokens: number;
  send(to: Readonly<{ provider: AiProvider; userId: string; signal?: AbortSignal | undefined }>): Promise<Omit<AiResponse, "output"> & Readonly<{ output: Output }>>;
}>;

/** More than this says nothing new, and every one of them costs money. */
const MAX_PROBLEMS = 30;

const placeOf = (path: readonly PropertyKey[]) => path.join(".") || "(root)";
/** Names of fields, never their values. */
const placesOf = (error: z.ZodError) => [...new Set(error.issues.map(({ path }) => placeOf(path)))];
/** The same, with the fields that should not be there. Only for what Iuno put together itself. */
const fieldsOf = (error: z.ZodError) => [...new Set(error.issues.flatMap((issue) =>
  issue.code === "unrecognized_keys" ? issue.keys.map((key) => placeOf([...issue.path, key])) : [placeOf(issue.path)]))];

/**
 * JSON between two marks that it cannot contain itself, so that nothing in it
 * can pass for the end of it.
 */
const between = (mark: string, content: unknown) => `<${mark}>\n${JSON.stringify(content).replaceAll("<", "\\u003c")}\n</${mark}>`;
export const renderData = (context: unknown): string => between("data", context);
const renderCorrection = ({ answer, problems }: AiCorrection) =>
  between("koreksi", { jawaban: answer, masalah: problems.slice(0, MAX_PROBLEMS).map(({ at, problem, found }) => ({ tempat: at, masalah: problem, potongan: found })) });

/**
 * At most how many tokens a text is. Indonesian and JSON take about three to
 * four bytes a token; counting exactly needs a different table for every model.
 */
export const estimateTokens = (text: string): number => Math.ceil(Buffer.byteLength(text) / 2.5);

/**
 * Gets one question ready. What will be sent holds nothing but what the task
 * lists, and what comes back has the shape that the task asks for. Whether it is
 * also true is not checked here.
 */
export function prepareTask<Context, Output>(task: AiTask<Context, Output>, { model, context, correction }: {
  model: AiModel;
  context: Context;
  correction?: AiCorrection | undefined;
}): PreparedTask<Output> {
  const allowed = task.context.safeParse(context);
  if (!allowed.success) throw new AiContextError(fieldsOf(allowed.error));

  const input = correction === undefined ? renderData(allowed.data) : `${renderData(allowed.data)}\n${renderCorrection(correction)}`;
  const schema = toJsonSchema(task.output);
  const inputTokens = estimateTokens(task.instructions + input + JSON.stringify(schema));
  if (inputTokens > model.limits.inputTokens) throw new AiError("invalid_request", { detail: "too_long" });

  return {
    model, inputTokens,
    async send({ provider, userId, signal }) {
      if (model.provider !== provider.id) throw new TypeError(`${model.id} does not run at ${provider.id}`);
      const response = await provider.generate({ model, instructions: task.instructions, input, output: { name: task.name, schema }, user: pseudonymOf(userId), signal });
      const output = task.output.safeParse(response.output);
      if (!output.success) throw new AiError("invalid_output", { usage: response.usage, detail: placesOf(output.error).join(", ") });
      return { ...response, output: output.data };
    },
  };
}
