import type { ZodType } from "zod";

import { ResolveSyncConflictSchema, SyncBatchResultSchema, SyncBatchSchema, SyncChangePageSchema, SyncCompletedSchema, SyncConflictListSchema, SyncConflictPreviewSchema } from "./sync.js";

const jsonOf = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
const problem = { $ref: "#/components/responses/Problem" };
const validationProblem = { $ref: "#/components/responses/ValidationProblem" };
const conflictProblem = { $ref: "#/components/responses/ConflictProblem" };
const preconditionProblem = { $ref: "#/components/responses/PreconditionProblem" };

export const syncSchemas: Record<string, ZodType> = {
  SyncBatch: SyncBatchSchema,
  SyncBatchResult: SyncBatchResultSchema,
  SyncChangePage: SyncChangePageSchema,
  SyncConflictList: SyncConflictListSchema,
  SyncCompleted: SyncCompletedSchema,
  SyncConflictPreview: SyncConflictPreviewSchema,
  ResolveSyncConflict: ResolveSyncConflictSchema,
};

export const syncPaths = {
  "/v1/sync/batch": {
    post: {
      operationId: "syncBatch",
      summary: "Send changes that were made without a connection",
      description: "Needs no `Idempotency-Key`: every operation has its own ID and is applied once, however often it is sent. Each one succeeds or fails by itself, so the answer is 200 even when some failed. Send them in the order in which they were made.",
      requestBody: { required: true, content: jsonOf("SyncBatch") },
      responses: { "200": { description: "One result per operation, in the order in which they were sent", content: jsonOf("SyncBatchResult") }, "400": validationProblem, "413": problem, default: problem },
    },
  },
  "/v1/sync/changes": {
    get: {
      operationId: "listSyncChanges",
      summary: "What changed since the last time",
      description: "Without a cursor it gives everything there is. Keep the `cursor` of the last page and send it the next time.",
      parameters: [{ $ref: "#/components/parameters/Cursor" }, { $ref: "#/components/parameters/Limit" }],
      responses: { "200": { description: "One page", content: jsonOf("SyncChangePage") }, "400": validationProblem, default: problem },
    },
  },
  "/v1/sync/conflicts": {
    get: {
      operationId: "listSyncConflicts",
      summary: "Changes about which the user has to decide",
      description: "Each one with what the device sent, what it was based on, and what is on the server now. The oldest first, at most 50.",
      responses: { "200": { description: "Open conflicts", content: jsonOf("SyncConflictList") }, default: problem },
    },
  },
  "/v1/sync/conflicts/{operationId}/resolve": {
    parameters: [{ name: "operationId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
    post: {
      operationId: "resolveSyncConflict",
      summary: "Settle a conflict",
      description: "Answers 412 when the server has another version than `serverVersion` by now. A cancelled transaction stays cancelled: choosing the version of the device records it as a new one, whose ID is in the answer.",
      parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
      requestBody: { required: true, content: jsonOf("ResolveSyncConflict") },
      responses: { "200": { description: "How it ended", content: jsonOf("SyncCompleted") }, "400": validationProblem, "404": problem, "409": conflictProblem, "412": preconditionProblem, default: problem },
    },
  },
  "/v1/sync/conflicts/{operationId}/preview": {
    parameters: [{ name: "operationId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
    post: {
      operationId: "previewSyncConflict",
      summary: "What a choice about a transaction would do to the portfolio",
      description: "Takes the same choice as `resolve`, applies the same rules, and stores nothing. Needs no `Idempotency-Key`. Only for transactions: a journal entry changes no holdings.",
      requestBody: { required: true, content: jsonOf("ResolveSyncConflict") },
      responses: { "200": { description: "The cash and the holdings that would change", content: jsonOf("SyncConflictPreview") }, "400": validationProblem, "404": problem, "409": conflictProblem, "412": preconditionProblem, default: problem },
    },
  },
};
