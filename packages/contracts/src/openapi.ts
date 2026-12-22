import { z, type ZodType } from "zod";

import {
  ApiMetadataSchema,
  CreatePortfolioTransactionSchema,
  HealthResponseSchema,
  PortfolioSummarySchema,
  PortfolioTransactionListSchema,
  PortfolioTransactionSchema,
  ProblemDetailsSchema,
  ReadinessResponseSchema,
  ReplacePortfolioTransactionSchema,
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
      "/v1/ready": {
        get: {
          operationId: "getReadiness",
          summary: "Check whether the API can reach its database",
          responses: {
            "200": {
              description: "The API can serve requests that need the database",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ReadinessResponse" },
                },
              },
            },
            "503": { $ref: "#/components/responses/Problem" },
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
      "/v1/portfolio/summary": {
        get: {
          operationId: "getPortfolioSummary",
          summary: "Get the owner portfolio summary",
          responses: {
            "200": {
              description: "Point-in-time portfolio summary",
              content: { "application/json": { schema: { $ref: "#/components/schemas/PortfolioSummary" } } },
            },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/portfolio/transactions": {
        get: {
          operationId: "listPortfolioTransactions",
          summary: "List portfolio ledger entries",
          responses: {
            "200": {
              description: "Portfolio transactions",
              content: { "application/json": { schema: { $ref: "#/components/schemas/PortfolioTransactionList" } } },
            },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
        post: {
          operationId: "createPortfolioTransaction",
          summary: "Append an idempotent portfolio transaction",
          requestBody: {
            required: true,
            content: { "application/json": { schema: { $ref: "#/components/schemas/CreatePortfolioTransaction" } } },
          },
          responses: {
            "201": {
              description: "Transaction created",
              content: { "application/json": { schema: { $ref: "#/components/schemas/PortfolioTransaction" } } },
            },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/portfolio/transactions/{transactionId}": {
        put: {
          operationId: "replacePortfolioTransaction",
          summary: "Correct an active portfolio transaction",
          parameters: [{ name: "transactionId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
          requestBody: {
            required: true,
            content: { "application/json": { schema: { $ref: "#/components/schemas/ReplacePortfolioTransaction" } } },
          },
          responses: {
            "200": {
              description: "Transaction corrected",
              content: { "application/json": { schema: { $ref: "#/components/schemas/PortfolioTransaction" } } },
            },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
        delete: {
          operationId: "voidPortfolioTransaction",
          summary: "Void a portfolio transaction without erasing its audit history",
          parameters: [{ name: "transactionId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
          responses: {
            "204": { description: "Transaction voided" },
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
        ReadinessResponse: toOpenApiSchema(ReadinessResponseSchema),
        ProblemDetails: toOpenApiSchema(ProblemDetailsSchema),
        CreatePortfolioTransaction: toOpenApiSchema(CreatePortfolioTransactionSchema),
        ReplacePortfolioTransaction: toOpenApiSchema(ReplacePortfolioTransactionSchema),
        PortfolioTransaction: toOpenApiSchema(PortfolioTransactionSchema),
        PortfolioTransactionList: toOpenApiSchema(PortfolioTransactionListSchema),
        PortfolioSummary: toOpenApiSchema(PortfolioSummarySchema),
      },
    },
  } as const;
}

export type IunoOpenApiDocument = ReturnType<typeof createOpenApiDocument>;
