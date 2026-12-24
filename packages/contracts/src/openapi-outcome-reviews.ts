import type { ZodType } from "zod";

import { CompleteOutcomeReviewSchema, DecisionQualitySchema, OutcomeReviewPageSchema, OutcomeReviewReceiptSchema, OutcomeReviewSchema, PostponeOutcomeReviewSchema } from "./outcome-reviews.js";

const jsonOf = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
const problem = { $ref: "#/components/responses/Problem" };
const validationProblem = { $ref: "#/components/responses/ValidationProblem" };
const conflictProblem = { $ref: "#/components/responses/ConflictProblem" };
const preconditionProblem = { $ref: "#/components/responses/PreconditionProblem" };
const change = [{ $ref: "#/components/parameters/IdempotencyKey" }, { $ref: "#/components/parameters/IfMatch" }];
const headers = { ETag: { $ref: "#/components/headers/ETag" } };
const reviewId = [{ name: "reviewId", in: "path", required: true, schema: { type: "string", format: "uuid" } }];
const changed = {
  "200": { description: "Where the review stands now", headers, content: jsonOf("OutcomeReviewReceipt") },
  "400": validationProblem, "404": problem, "409": conflictProblem, "412": preconditionProblem, "503": problem, default: problem,
};

export const outcomeReviewSchemas: Record<string, ZodType> = {
  OutcomeReview: OutcomeReviewSchema,
  OutcomeReviewPage: OutcomeReviewPageSchema,
  OutcomeReviewReceipt: OutcomeReviewReceiptSchema,
  CompleteOutcomeReview: CompleteOutcomeReviewSchema,
  PostponeOutcomeReview: PostponeOutcomeReviewSchema,
  DecisionQuality: DecisionQualitySchema,
};

export const outcomeReviewPaths = {
  "/v1/outcome-reviews": {
    get: {
      operationId: "listOutcomeReviews",
      summary: "List reviews of earlier decisions",
      description: "A review belongs to the review date of a journal entry, or to a recommendation that was put off. What is due first comes first; of what is completed, the last one.",
      parameters: [
        { name: "status", in: "query", description: "`due` is what is open and whose day has come.", schema: { type: "string", enum: ["due", "open", "completed"], default: "open" } },
        { $ref: "#/components/parameters/Cursor" },
        { $ref: "#/components/parameters/Limit" },
      ],
      responses: { "200": { description: "One page", content: jsonOf("OutcomeReviewPage") }, "400": validationProblem, default: problem },
    },
  },
  "/v1/outcome-reviews/summary": {
    get: {
      operationId: "getDecisionQuality",
      summary: "How well decisions were made",
      description: "Only about the process. A return does not tell whether a decision was a good one, so it is not part of this.",
      responses: { "200": { description: "Summary", content: jsonOf("DecisionQuality") }, default: problem },
    },
  },
  "/v1/outcome-reviews/{reviewId}": {
    parameters: reviewId,
    get: {
      operationId: "getOutcomeReview",
      summary: "Get one review",
      description: "`process` tells how the decision was made and `outcomes` what became of it. Neither says anything about the other.",
      responses: { "200": { description: "Review", headers, content: jsonOf("OutcomeReview") }, "400": validationProblem, "404": problem, default: problem },
    },
  },
  "/v1/outcome-reviews/{reviewId}/completion": {
    parameters: reviewId,
    put: {
      operationId: "completeOutcomeReview",
      summary: "Answer a review, or answer it again",
      description: "Stores how the decision was made and what became of it as it is known at the first answer. `nextReviewOn` plans another review.",
      parameters: change,
      requestBody: { required: true, content: jsonOf("CompleteOutcomeReview") },
      responses: changed,
    },
  },
  "/v1/outcome-reviews/{reviewId}/due-date": {
    parameters: reviewId,
    put: {
      operationId: "postponeOutcomeReview",
      summary: "Look back on another day",
      description: "Only while the review is open. The review date of a journal entry moves with it.",
      parameters: change,
      requestBody: { required: true, content: jsonOf("PostponeOutcomeReview") },
      responses: changed,
    },
  },
};
