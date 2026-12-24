import type { AiModel } from "../../models.js";
import { AiError, type AiRequest } from "../../provider.js";

export const KEY = "test-key-RAHASIA";

export const requestFor = (model: AiModel): AiRequest => ({
  model, instructions: "Jelaskan data ini.", input: "<data>RAHASIA</data>", user: "0".repeat(64),
  output: { name: "example", schema: {
    type: "object",
    properties: { facts: { type: "array", minItems: 1, maxItems: 12, items: { type: "string", pattern: "^f[1-9]$" } }, pattern: { type: "string", enum: ["a", "b"] } },
    required: ["facts", "pattern"],
    additionalProperties: false,
  } },
});

/** Every adapter promises to fail with an `AiError` and nothing else. */
export async function failureOf(answer: Promise<unknown>): Promise<AiError> {
  const failure = await answer.then(() => null, (error: unknown) => error);
  if (failure instanceof AiError) return failure;
  throw new Error("It should have failed with an AiError", { cause: failure });
}
