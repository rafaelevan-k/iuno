import type { ZodType } from "zod";

import { BehaviorSignalPageSchema, BehaviorSignalReceiptSchema, BehaviorSignalSchema, CorrectBehaviorSignalSchema } from "./behavior.js";

const jsonOf = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
const problem = { $ref: "#/components/responses/Problem" };
const validationProblem = { $ref: "#/components/responses/ValidationProblem" };
const conflictProblem = { $ref: "#/components/responses/ConflictProblem" };
const preconditionProblem = { $ref: "#/components/responses/PreconditionProblem" };
const change = [{ $ref: "#/components/parameters/IdempotencyKey" }, { $ref: "#/components/parameters/IfMatch" }];
const headers = { ETag: { $ref: "#/components/headers/ETag" } };
const signalId = [{ name: "signalId", in: "path", required: true, schema: { type: "string", format: "uuid" } }];
const changed = {
  "200": { description: "What is left of the signal", headers, content: jsonOf("BehaviorSignalReceipt") },
  "400": validationProblem, "404": problem, "409": conflictProblem, "412": preconditionProblem, default: problem,
};

export const behaviorSchemas: Record<string, ZodType> = {
  BehaviorSignal: BehaviorSignalSchema,
  BehaviorSignalPage: BehaviorSignalPageSchema,
  BehaviorSignalReceipt: BehaviorSignalReceiptSchema,
  CorrectBehaviorSignal: CorrectBehaviorSignalSchema,
};

export const behaviorPaths = {
  "/v1/behavior/signals": {
    get: {
      operationId: "listBehaviorSignals",
      summary: "List patterns in the user's own decisions, the newest first",
      description: "They are found in the background after a transaction, a decision, or the journal changes. A pattern needs a minimum of evidence. Each kind can be switched off in the settings.",
      parameters: [
        { name: "status", in: "query", description: "`all` also gives what was dismissed or is over.", schema: { type: "string", enum: ["current", "all"], default: "current" } },
        { $ref: "#/components/parameters/Cursor" },
        { $ref: "#/components/parameters/Limit" },
      ],
      responses: { "200": { description: "One page", content: jsonOf("BehaviorSignalPage") }, "400": validationProblem, default: problem },
    },
  },
  "/v1/behavior/signals/{signalId}": {
    parameters: signalId,
    get: {
      operationId: "getBehaviorSignal",
      summary: "Get one signal",
      responses: { "200": { description: "Signal", headers, content: jsonOf("BehaviorSignal") }, "400": validationProblem, "404": problem, default: problem },
    },
    delete: {
      operationId: "deleteBehaviorSignal",
      summary: "Delete a signal",
      description: "Only the references of its evidence are kept, so that the same evidence does not bring it back.",
      parameters: change,
      responses: { "204": { description: "Deleted" }, "400": validationProblem, "404": problem, "409": conflictProblem, "412": preconditionProblem, default: problem },
    },
  },
  "/v1/behavior/signals/{signalId}/confirm": {
    parameters: signalId,
    post: {
      operationId: "confirmBehaviorSignal",
      summary: "Say that a signal is right",
      description: "Also takes back an earlier dismissal, unless a newer signal of the same kind took its place.",
      parameters: change,
      responses: changed,
    },
  },
  "/v1/behavior/signals/{signalId}/correction": {
    parameters: signalId,
    put: {
      operationId: "correctBehaviorSignal",
      summary: "Say which evidence does not count",
      description: "The signal is judged again at once on what is left, and is over when that is too little. The evidence stays out of every later signal of this kind.",
      parameters: change,
      requestBody: { required: true, content: jsonOf("CorrectBehaviorSignal") },
      responses: changed,
    },
  },
  "/v1/behavior/signals/{signalId}/dismiss": {
    parameters: signalId,
    post: {
      operationId: "dismissBehaviorSignal",
      summary: "Say that a signal is wrong",
      description: "It has no effect any more, and the same evidence does not bring it back.",
      parameters: change,
      responses: changed,
    },
  },
};
