import type { ZodType } from "zod";

import { CorporateActionListSchema, CorporateActionSchema, RecordCorporateActionSchema } from "./corporate-actions.js";

const jsonOf = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
const problem = { $ref: "#/components/responses/Problem" };
const validationProblem = { $ref: "#/components/responses/ValidationProblem" };
const conflictProblem = { $ref: "#/components/responses/ConflictProblem" };
const idempotencyKey = { $ref: "#/components/parameters/IdempotencyKey" };
const instrumentId = { name: "instrumentId", in: "path", required: true, schema: { type: "string", format: "uuid" } };

export const corporateActionSchemas: Record<string, ZodType> = {
  RecordCorporateAction: RecordCorporateActionSchema,
  CorporateAction: CorporateActionSchema,
  CorporateActionList: CorporateActionListSchema,
};

export const corporateActionPaths = {
  "/v1/instruments/{instrumentId}/corporate-actions": {
    parameters: [instrumentId],
    get: {
      operationId: "listCorporateActions",
      summary: "List splits, bonus shares, unit distributions, and maturities",
      description: "Cancelled actions are included. The latest effective date comes first.",
      responses: { "200": { description: "Corporate actions", content: jsonOf("CorporateActionList") }, "400": validationProblem, "404": problem, default: problem },
    },
    post: {
      operationId: "recordCorporateAction",
      summary: "Record a corporate action, also one from the past",
      description: "Units, average cost, and comparisons of prices are recalculated from it at once. The total cost basis never changes. It is refused when recorded sales would no longer be covered.",
      parameters: [idempotencyKey],
      requestBody: { required: true, content: jsonOf("RecordCorporateAction") },
      responses: { "201": { description: "Action recorded", content: jsonOf("CorporateAction") }, "400": validationProblem, "404": problem, "409": conflictProblem, default: problem },
    },
  },
  "/v1/instruments/{instrumentId}/corporate-actions/{actionId}": {
    parameters: [instrumentId, { name: "actionId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
    delete: {
      operationId: "cancelCorporateAction",
      summary: "Cancel a corporate action that was recorded by mistake",
      description: "The action stays in the list as cancelled and no longer counts.",
      parameters: [idempotencyKey],
      responses: { "204": { description: "Action cancelled" }, "400": validationProblem, "404": problem, "409": conflictProblem, default: problem },
    },
  },
};
