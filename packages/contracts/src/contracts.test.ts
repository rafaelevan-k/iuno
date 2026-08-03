import { describe, expect, it } from "vitest";

import {
  ApiMetadataSchema,
  CursorPaginationQuerySchema,
  CursorTokenSchema,
  HealthResponseSchema,
  ProblemDetailsSchema,
  createCursorPageSchema,
} from "./schemas.js";
import { createOpenApiDocument } from "./openapi.js";

describe("shared API contracts", () => {
  it("accepts the current API success responses", () => {
    expect(
      ApiMetadataSchema.safeParse({
        name: "Iuno Investment Assistant API",
        apiVersion: "v1",
        status: "available",
      }).success,
    ).toBe(true);

    expect(
      HealthResponseSchema.safeParse({
        status: "ok",
        service: "iuno-api",
        apiVersion: "v1",
        timestamp: "2026-08-03T00:00:00.000Z",
      }).success,
    ).toBe(true);
  });

  it("rejects an unsupported problem code", () => {
    const result = ProblemDetailsSchema.safeParse({
      type: "urn:iuno:problem:unknown",
      title: "Unknown",
      status: 400,
      detail: "Unknown problem",
      instance: "/v1/example",
      code: "UNKNOWN_CODE",
    });

    expect(result.success).toBe(false);
  });

  it("normalizes and limits cursor pagination input", () => {
    expect(CursorPaginationQuerySchema.parse({ limit: "25" })).toEqual({
      limit: 25,
    });
    expect(CursorPaginationQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(
      CursorPaginationQuerySchema.safeParse({ limit: "101" }).success,
    ).toBe(false);
    expect(CursorTokenSchema.safeParse("not a cursor").success).toBe(false);
  });

  it("creates a typed cursor page contract", () => {
    const schema = createCursorPageSchema(ApiMetadataSchema);

    expect(
      schema.safeParse({
        items: [],
        pageInfo: { nextCursor: null, hasNextPage: false },
      }).success,
    ).toBe(true);
  });

  it("generates an OpenAPI 3.1 document from the schemas", () => {
    const document = createOpenApiDocument();

    expect(document.openapi).toBe("3.1.0");
    expect(document.paths["/v1/health"].get.operationId).toBe("getHealth");
    expect(document.components.schemas.ProblemDetails).toMatchObject({
      type: "object",
    });
    expect(document.components.responses.Problem.content).toHaveProperty(
      "application/problem+json",
    );
  });
});
