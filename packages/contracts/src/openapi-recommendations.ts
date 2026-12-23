import type { ZodType } from "zod";

import {
  CreateRecommendationRequestSchema,
  RecommendationActionSchema,
  RecommendationJobSchema,
  RecommendationPageSchema,
  RecommendationSchema,
} from "./recommendations.js";

const jsonOf = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
const problem = { $ref: "#/components/responses/Problem" };
const validationProblem = { $ref: "#/components/responses/ValidationProblem" };
const conflictProblem = { $ref: "#/components/responses/ConflictProblem" };
const idOf = (name: string) => ({ name, in: "path", required: true, schema: { type: "string", format: "uuid" } });

export const recommendationSchemas: Record<string, ZodType> = {
  CreateRecommendationRequest: CreateRecommendationRequestSchema,
  RecommendationJob: RecommendationJobSchema,
  Recommendation: RecommendationSchema,
  RecommendationPage: RecommendationPageSchema,
};

export const recommendationPaths = {
  "/v1/recommendation-requests": {
    post: {
      operationId: "requestRecommendation",
      summary: "Ask what to do with an amount of money",
      description: "Answers at once with a job. A profile that is incomplete or outdated is refused with PROFILE_INCOMPLETE, which names everything that is missing.",
      parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
      requestBody: { required: true, content: jsonOf("CreateRecommendationRequest") },
      responses: {
        "202": { description: "Accepted", headers: { Location: { description: "Where to follow the job", schema: { type: "string" } } }, content: jsonOf("RecommendationJob") },
        "400": validationProblem,
        "404": problem,
        "409": conflictProblem,
        default: problem,
      },
    },
  },
  "/v1/recommendation-jobs/{jobId}": {
    parameters: [idOf("jobId")],
    get: {
      operationId: "getRecommendationJob",
      summary: "Get how far a request has come",
      responses: { "200": { description: "Status of the job", content: jsonOf("RecommendationJob") }, "400": validationProblem, "404": problem, default: problem },
    },
  },
  "/v1/recommendations": {
    get: {
      operationId: "listRecommendations",
      summary: "List earlier recommendations, the newest first",
      parameters: [
        { name: "action", in: "query", schema: { type: "string", enum: RecommendationActionSchema.options } },
        { $ref: "#/components/parameters/Cursor" },
        { $ref: "#/components/parameters/Limit" },
      ],
      responses: { "200": { description: "One page", content: jsonOf("RecommendationPage") }, "400": validationProblem, default: problem },
    },
  },
  "/v1/recommendations/{recommendationId}": {
    parameters: [idOf("recommendationId")],
    get: {
      operationId: "getRecommendation",
      summary: "Get a recommendation with its reasons, facts, judged candidates, and versions",
      description: "It never changes after it was made. Compare `freshUntil` with the present time before acting on it.",
      responses: { "200": { description: "Recommendation", content: jsonOf("Recommendation") }, "400": validationProblem, "404": problem, default: problem },
    },
  },
};
