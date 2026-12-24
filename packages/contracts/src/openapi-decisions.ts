import type { ZodType } from "zod";

import {
  EmotionSchema,
  JournalEntrySchema,
  JournalPageSchema,
  JournalReceiptSchema,
  RecommendationDecisionListSchema,
  RecommendationDecisionSchema,
  RecordDecisionSchema,
  WriteJournalEntrySchema,
} from "./decisions.js";

const jsonOf = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
const problem = { $ref: "#/components/responses/Problem" };
const validationProblem = { $ref: "#/components/responses/ValidationProblem" };
const conflictProblem = { $ref: "#/components/responses/ConflictProblem" };
const preconditionProblem = { $ref: "#/components/responses/PreconditionProblem" };
const idempotencyKey = { $ref: "#/components/parameters/IdempotencyKey" };
const ifMatch = { $ref: "#/components/parameters/IfMatch" };
const headers = { ETag: { $ref: "#/components/headers/ETag" } };
const idOf = (name: string) => ({ name, in: "path", required: true, schema: { type: "string", format: "uuid" } });
const linkedTo = (name: string) => ({ name, in: "query", schema: { type: "string", format: "uuid" } });

export const decisionSchemas: Record<string, ZodType> = {
  RecordDecision: RecordDecisionSchema,
  RecommendationDecision: RecommendationDecisionSchema,
  RecommendationDecisionList: RecommendationDecisionListSchema,
  WriteJournalEntry: WriteJournalEntrySchema,
  JournalEntry: JournalEntrySchema,
  JournalPage: JournalPageSchema,
  JournalReceipt: JournalReceiptSchema,
};

export const decisionPaths = {
  "/v1/recommendations/{recommendationId}/decision": {
    parameters: [idOf("recommendationId")],
    post: {
      operationId: "recordDecision",
      summary: "Record what the user decided about a recommendation",
      description: "Another decision is added; earlier ones stay. It never makes a transaction. Once accepted, a transaction can name the recommendation in `recommendationId`.",
      parameters: [idempotencyKey],
      requestBody: { required: true, content: jsonOf("RecordDecision") },
      responses: { "201": { description: "Decision recorded", content: jsonOf("RecommendationDecision") }, "400": validationProblem, "404": problem, "409": conflictProblem, default: problem },
    },
  },
  "/v1/recommendations/{recommendationId}/decisions": {
    parameters: [idOf("recommendationId")],
    get: {
      operationId: "listDecisions",
      summary: "List every decision about a recommendation, the newest first",
      responses: { "200": { description: "Decisions", content: jsonOf("RecommendationDecisionList") }, "400": validationProblem, "404": problem, default: problem },
    },
  },
  "/v1/journal": {
    get: {
      operationId: "listJournal",
      summary: "List journal entries, the newest first",
      parameters: [
        { name: "search", in: "query", description: "Part of the thesis or the expectation, in any letter case.", schema: { type: "string", minLength: 1, maxLength: 100 } },
        { name: "emotion", in: "query", schema: { type: "string", enum: EmotionSchema.options } },
        linkedTo("instrumentId"),
        linkedTo("transactionId"),
        linkedTo("recommendationId"),
        { name: "review", in: "query", description: "`due` for those whose review date has come.", schema: { type: "string", enum: ["all", "due"], default: "all" } },
        { $ref: "#/components/parameters/Cursor" },
        { $ref: "#/components/parameters/Limit" },
      ],
      responses: { "200": { description: "One page", content: jsonOf("JournalPage") }, "400": validationProblem, default: problem },
    },
    post: {
      operationId: "createJournalEntry",
      summary: "Write a journal entry",
      description: "The text is stored encrypted. The answer does not repeat it.",
      parameters: [idempotencyKey],
      requestBody: { required: true, content: jsonOf("WriteJournalEntry") },
      responses: { "201": { description: "Entry written", headers, content: jsonOf("JournalReceipt") }, "400": validationProblem, "409": conflictProblem, default: problem },
    },
  },
  "/v1/journal/{entryId}": {
    parameters: [idOf("entryId")],
    get: {
      operationId: "getJournalEntry",
      summary: "Get one journal entry",
      responses: { "200": { description: "Journal entry", headers, content: jsonOf("JournalEntry") }, "400": validationProblem, "404": problem, default: problem },
    },
    put: {
      operationId: "replaceJournalEntry",
      summary: "Change a journal entry",
      parameters: [idempotencyKey, ifMatch],
      requestBody: { required: true, content: jsonOf("WriteJournalEntry") },
      responses: { "200": { description: "Changed", headers, content: jsonOf("JournalReceipt") }, "400": validationProblem, "404": problem, "409": conflictProblem, "412": preconditionProblem, default: problem },
    },
    delete: {
      operationId: "deleteJournalEntry",
      summary: "Delete a journal entry",
      description: "It can be restored until the retention period in the settings is over; then it is gone.",
      parameters: [idempotencyKey, ifMatch],
      responses: { "204": { description: "Deleted" }, "400": validationProblem, "404": problem, "409": conflictProblem, "412": preconditionProblem, default: problem },
    },
  },
  "/v1/journal/{entryId}/restore": {
    parameters: [idOf("entryId")],
    post: {
      operationId: "restoreJournalEntry",
      summary: "Bring back a deleted journal entry",
      description: "An entry that was not deleted stays as it is.",
      parameters: [idempotencyKey],
      responses: { "200": { description: "The entry is there", headers, content: jsonOf("JournalReceipt") }, "400": validationProblem, "404": problem, "409": conflictProblem, default: problem },
    },
  },
};
