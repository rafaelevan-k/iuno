import type { ZodType } from "zod";

import {
  CreateRecommendationRequestSchema,
  RecommendationActionSchema,
  RecommendationJobEventSchema,
  RecommendationJobSchema,
  RecommendationPageSchema,
  RecommendationSchema,
} from "./recommendations.js";

const jsonOf = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
const problem = { $ref: "#/components/responses/Problem" };
const validationProblem = { $ref: "#/components/responses/ValidationProblem" };
const conflictProblem = { $ref: "#/components/responses/ConflictProblem" };
const accepted = { description: "Accepted", headers: { Location: { description: "Where to follow the job", schema: { type: "string" } } }, content: jsonOf("RecommendationJob") };
const idOf = (name: string) => ({ name, in: "path", required: true, schema: { type: "string", format: "uuid" } });

export const recommendationSchemas: Record<string, ZodType> = {
  CreateRecommendationRequest: CreateRecommendationRequestSchema,
  RecommendationJob: RecommendationJobSchema,
  RecommendationJobEvent: RecommendationJobEventSchema,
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
        "202": accepted,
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
      description: "For clients that cannot use the event stream: it has the same events.",
      responses: { "200": { description: "Status of the job", content: jsonOf("RecommendationJob") }, "400": validationProblem, "404": problem, default: problem },
    },
  },
  "/v1/recommendation-jobs/{jobId}/events": {
    parameters: [idOf("jobId")],
    get: {
      operationId: "followRecommendationJob",
      summary: "Follow a job as server-sent events",
      description: "The `data` of each message is a RecommendationJobEvent and its `id` the sequence number. The server closes the connection after the last event, but also after a while before that: connect again with `Last-Event-ID` to continue. Lines that start with a colon only keep the connection open.",
      parameters: [{ name: "Last-Event-ID", in: "header", description: "Sends only what came after this event", schema: { type: "integer", minimum: 0 } }],
      responses: {
        "200": { description: "The events so far, and then each new one", content: { "text/event-stream": { schema: { type: "string" } } } },
        "204": { description: "The job is over and everything was sent before; do not connect again" },
        "400": validationProblem,
        "404": problem,
        default: problem,
      },
    },
  },
  "/v1/recommendation-jobs/{jobId}/cancel": {
    parameters: [idOf("jobId")],
    post: {
      operationId: "cancelRecommendationJob",
      summary: "Stop a job",
      description: "A job that is cancelled never leads to a recommendation. One that was over already stays as it is, so check `status`.",
      parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
      responses: { "200": { description: "The job as it is now", content: jsonOf("RecommendationJob") }, "400": validationProblem, "404": problem, "409": conflictProblem, default: problem },
    },
  },
  "/v1/recommendation-jobs/{jobId}/retry": {
    parameters: [idOf("jobId")],
    post: {
      operationId: "retryRecommendationJob",
      summary: "Ask the same again",
      description: "Starts a new job with the present profile and prices. Only for a job that failed or was cancelled; for another one the answer is JOB_CONFLICT.",
      parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
      responses: { "202": accepted, "400": validationProblem, "404": problem, "409": conflictProblem, default: problem },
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
