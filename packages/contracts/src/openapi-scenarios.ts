import type { ZodType } from "zod";

import { ScenarioOptionsSchema, ScenarioParametersSchema, ScenarioResultSchema } from "./scenarios.js";

const jsonOf = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
const problem = { $ref: "#/components/responses/Problem" };

export const scenarioSchemas: Record<string, ZodType> = {
  ScenarioParameters: ScenarioParametersSchema,
  ScenarioOptions: ScenarioOptionsSchema,
  ScenarioResult: ScenarioResultSchema,
};

export const scenarioPaths = {
  "/v1/scenarios": {
    get: {
      operationId: "getScenarioOptions",
      summary: "List the ready-made scenarios, the limits of each parameter, and the assumptions",
      responses: { "200": { description: "Scenario options", content: jsonOf("ScenarioOptions") }, default: problem },
    },
    post: {
      operationId: "runScenario",
      summary: "Calculate what a change would do to the portfolio, goals, and emergency fund",
      description: "Stores nothing. Without a change, everything equals the present situation.",
      requestBody: { required: true, content: jsonOf("ScenarioParameters") },
      responses: { "200": { description: "Present and changed situation", content: jsonOf("ScenarioResult") }, "400": { $ref: "#/components/responses/ValidationProblem" }, default: problem },
    },
  },
};
