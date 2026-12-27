import type { ZodType } from "zod";

import { DataHealthSchema, PriceRefreshSchema, RetriedJobSchema, SystemHealthSchema } from "./health.js";

const jsonOf = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
const problem = { $ref: "#/components/responses/Problem" };
const validationProblem = { $ref: "#/components/responses/ValidationProblem" };
const conflictProblem = { $ref: "#/components/responses/ConflictProblem" };
const idempotencyKey = { $ref: "#/components/parameters/IdempotencyKey" };
const tooSoonProblem = {
  description: "RATE_LIMIT_EXCEEDED: this was done a moment ago. `Retry-After` says for how many seconds",
  headers: { "Retry-After": { schema: { type: "integer" } } },
  content: { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" } } },
};

export const healthSchemas: Record<string, ZodType> = {
  DataHealth: DataHealthSchema,
  PriceRefresh: PriceRefreshSchema,
  SystemHealth: SystemHealthSchema,
  RetriedJob: RetriedJobSchema,
};

export const healthPaths = {
  "/v1/data-health": {
    get: {
      operationId: "getDataHealth",
      summary: "How old and how good the data of each source is",
      description: "Counts per source. `GET /v1/data-sources` names the instruments behind them.",
      responses: { "200": { description: "DataHealth", content: jsonOf("DataHealth") }, default: problem },
    },
  },
  "/v1/data-health/refresh": {
    post: {
      operationId: "refreshPrices",
      summary: "Ask the automatic sources for new prices now",
      description: "Asks for what is still missing, in the background and within the quota of each source. Possible once every 15 minutes; as long as it runs, asking again gives the same one. JOB_CONFLICT when no source can be asked now: `GET /v1/data-health` says why.",
      parameters: [idempotencyKey],
      responses: { "202": { description: "PriceRefresh", content: jsonOf("PriceRefresh") }, "400": validationProblem, "409": conflictProblem, "429": tooSoonProblem, default: problem },
    },
  },
  "/v1/system-health": {
    get: {
      operationId: "getSystemHealth",
      summary: "What failed, what waits, and what does less than it could",
      description: "Failures only have a code and a trace ID. What was being worked on, and what an error said, stay on the server.",
      responses: { "200": { description: "SystemHealth", content: jsonOf("SystemHealth") }, default: problem },
    },
  },
  "/v1/system-health/jobs/{jobId}/retry": {
    parameters: [{ name: "jobId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
    post: {
      operationId: "retryFailedJob",
      summary: "Try a job that was given up once more",
      description: "One attempt, and possible again a minute after it failed. JOB_CONFLICT when it did not fail, or when trying again does not help.",
      parameters: [idempotencyKey],
      responses: { "202": { description: "RetriedJob", content: jsonOf("RetriedJob") }, "400": validationProblem, "404": problem, "409": conflictProblem, "429": tooSoonProblem, default: problem },
    },
  },
};
