import { readApiConfig, type ApiConfig } from "@iuno/config";
import {
  ApiMetadataSchema,
  CursorPaginationQuerySchema,
  HealthResponseSchema,
  PROBLEM_CODES,
  ProblemDetailsSchema,
} from "@iuno/contracts";
import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { createApp } from "./app.js";
import { errorHandler } from "./http/errors.js";
import {
  getValidatedRequest,
  validateRequest,
} from "./http/validation.js";

describe("Iuno API v1", () => {
  const baseTestConfig = readApiConfig({
    NODE_ENV: "test",
    REQUEST_LOGGING: "false",
  });
  const app = createApp({ config: baseTestConfig });

  const createTestConfig = (
    overrides: Partial<ApiConfig> = {},
  ): ApiConfig => ({
    ...baseTestConfig,
    ...overrides,
  });

  it("returns API metadata from the version root", async () => {
    const response = await request(app).get("/v1").expect(200);

    expect(ApiMetadataSchema.parse(response.body)).toEqual({
      name: "Iuno Investment Assistant API",
      apiVersion: "v1",
      status: "available",
    });
    expect(response.headers["x-request-id"]).toMatch(
      /^[0-9a-f-]{36}$/i,
    );
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("allows configured origins and rejects other browser origins", async () => {
    const allowedResponse = await request(app)
      .get("/v1")
      .set("Origin", "http://localhost:3000")
      .expect(200);
    expect(allowedResponse.headers["access-control-allow-origin"]).toBe(
      "http://localhost:3000",
    );

    const rejectedResponse = await request(app)
      .get("/v1")
      .set("Origin", "https://untrusted.example")
      .expect(403);
    expect(ProblemDetailsSchema.parse(rejectedResponse.body).code).toBe(
      PROBLEM_CODES.corsOriginDenied,
    );
  });

  it("returns a stable problem after the rate limit is exceeded", async () => {
    const rateLimitedApp = createApp({
      config: createTestConfig({ rateLimitMax: 1 }),
    });

    await request(rateLimitedApp).get("/v1").expect(200);
    const response = await request(rateLimitedApp).get("/v1").expect(429);

    expect(ProblemDetailsSchema.parse(response.body).code).toBe(
      PROBLEM_CODES.rateLimitExceeded,
    );
  });

  it("returns a healthy status", async () => {
    const response = await request(app).get("/v1/health").expect(200);

    const body = HealthResponseSchema.parse(response.body);

    expect(body).toEqual({
      status: "ok",
      service: "iuno-api",
      apiVersion: "v1",
      timestamp: expect.any(String),
    });
  });

  it("serves the generated OpenAPI 3.1 document", async () => {
    const response = await request(app).get("/v1/openapi.json").expect(200);

    expect(response.headers["content-type"]).toMatch(
      /^application\/vnd\.oai\.openapi\+json/,
    );
    expect(response.body).toMatchObject({
      openapi: "3.1.0",
      paths: {
        "/v1/health": expect.any(Object),
      },
    });
  });

  it("returns a contract-valid problem for an unknown route", async () => {
    const response = await request(app).get("/v1/missing").expect(404);
    const problem = ProblemDetailsSchema.parse(response.body);

    expect(response.headers["content-type"]).toMatch(
      /^application\/problem\+json/,
    );
    expect(problem).toMatchObject({
      status: 404,
      instance: "/v1/missing",
      code: PROBLEM_CODES.routeNotFound,
    });
  });

  it("returns a stable problem code for malformed JSON", async () => {
    const response = await request(app)
      .post("/v1")
      .set("Content-Type", "application/json")
      .send('{"invalid"')
      .expect(400);
    const problem = ProblemDetailsSchema.parse(response.body);

    expect(problem.code).toBe(PROBLEM_CODES.malformedJson);
  });

  it("does not expose an unexpected internal error", async () => {
    const failingApp = express();
    failingApp.get("/failure", () => {
      throw new Error("sensitive implementation detail");
    });
    failingApp.use(errorHandler);

    const response = await request(failingApp).get("/failure").expect(500);
    const problem = ProblemDetailsSchema.parse(response.body);

    expect(problem.code).toBe(PROBLEM_CODES.internalServerError);
    expect(problem.detail).not.toContain("sensitive implementation detail");
  });

  it("validates and normalizes request data with shared contracts", async () => {
    const validationApp = express();
    validationApp.get(
      "/items",
      validateRequest({ query: CursorPaginationQuerySchema }),
      (_request, response) => {
        response.json(
          getValidatedRequest<{ query: { limit: number } }>(response),
        );
      },
    );
    validationApp.use(errorHandler);

    const validResponse = await request(validationApp)
      .get("/items?limit=25")
      .expect(200);
    expect(validResponse.body).toEqual({ query: { limit: 25 } });

    const invalidResponse = await request(validationApp)
      .get("/items?limit=101")
      .expect(400);
    const problem = ProblemDetailsSchema.parse(invalidResponse.body);

    expect(problem.code).toBe(PROBLEM_CODES.validationError);
    expect(problem.errors?.[0]?.path).toEqual(["query", "limit"]);
  });
});
