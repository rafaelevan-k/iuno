import { z, type ZodType } from "zod";

import {
  ApiMetadataSchema,
  HealthResponseSchema,
  ProblemDetailsSchema,
} from "./schemas.js";

function toOpenApiSchema(schema: ZodType): Record<string, unknown> {
  const jsonSchema = z.toJSONSchema(schema, {
    target: "draft-2020-12",
  });
  const { $schema, ...componentSchema } = jsonSchema;

  void $schema;
  return componentSchema;
}

export function createOpenApiDocument() {
  return {
    openapi: "3.1.0",
    info: {
      title: "Iuno Investment Assistant API",
      version: "0.1.0",
      description: "REST API for the private Iuno investment decision-support application.",
    },
    servers: [
      {
        url: "http://localhost:3001",
        description: "Local development",
      },
    ],
    paths: {
      "/v1": {
        get: {
          operationId: "getApiMetadata",
          summary: "Get API metadata",
          responses: {
            "200": {
              description: "API metadata",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ApiMetadata" },
                },
              },
            },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/health": {
        get: {
          operationId: "getHealth",
          summary: "Check API process health",
          responses: {
            "200": {
              description: "The API process is healthy",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/HealthResponse" },
                },
              },
            },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/openapi.json": {
        get: {
          operationId: "getOpenApiDocument",
          summary: "Get the OpenAPI document",
          responses: {
            "200": {
              description: "OpenAPI 3.1 document",
              content: {
                "application/vnd.oai.openapi+json": {
                  schema: { type: "object" },
                },
              },
            },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
    },
    components: {
      responses: {
        Problem: {
          description: "The request could not be completed",
          content: {
            "application/problem+json": {
              schema: { $ref: "#/components/schemas/ProblemDetails" },
            },
          },
        },
      },
      schemas: {
        ApiMetadata: toOpenApiSchema(ApiMetadataSchema),
        HealthResponse: toOpenApiSchema(HealthResponseSchema),
        ProblemDetails: toOpenApiSchema(ProblemDetailsSchema),
      },
    },
  } as const;
}

export type IunoOpenApiDocument = ReturnType<typeof createOpenApiDocument>;
