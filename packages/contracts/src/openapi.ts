import { z, type ZodType } from "zod";

import { importPaths, importSchemas } from "./openapi-imports.js";
import { instrumentPaths, instrumentSchemas } from "./openapi-instruments.js";
import { PortfolioContributionsSchema } from "./contributions.js";
import { PerformancePeriodSchema, PortfolioPerformanceSchema } from "./performance.js";
import { dataSourcePaths, dataSourceSchemas } from "./openapi-data-sources.js";
import { corporateActionPaths, corporateActionSchemas } from "./openapi-corporate-actions.js";
import { pricePaths, priceSchemas } from "./openapi-prices.js";
import { aiPaths, aiSchemas } from "./openapi-ai.js";
import { assistantPaths, assistantSchemas } from "./openapi-assistant.js";
import { behaviorPaths, behaviorSchemas } from "./openapi-behavior.js";
import { outcomeReviewPaths, outcomeReviewSchemas } from "./openapi-outcome-reviews.js";
import { decisionPaths, decisionSchemas } from "./openapi-decisions.js";
import { healthPaths, healthSchemas } from "./openapi-health.js";
import { privacyPaths, privacySchemas } from "./openapi-privacy.js";
import { productEventPaths, productEventSchemas } from "./openapi-product-events.js";
import { pushPaths, pushSchemas } from "./openapi-push.js";
import { recommendationPaths, recommendationSchemas } from "./openapi-recommendations.js";
import { scenarioPaths, scenarioSchemas } from "./openapi-scenarios.js";
import { syncPaths, syncSchemas } from "./openapi-sync.js";
import { watchlistPaths, watchlistSchemas } from "./openapi-watchlist.js";
import {
  ApiMetadataSchema,
  CreateFinancialBaselineSchema,
  CreatePortfolioTransactionSchema,
  CreateGoalSchema,
  CreateRiskAssessmentSchema,
  CursorTokenSchema,
  DEFAULT_PAGE_SIZE,
  FinancialBaselinePageSchema,
  FinancialBaselineSchema,
  HealthResponseSchema,
  IdempotencyKeySchema,
  MAX_PAGE_SIZE,
  PortfolioSummarySchema,
  PortfolioTransactionDetailSchema,
  PortfolioTransactionPageSchema,
  PortfolioTransactionTypeSchema,
  PortfolioTransactionSchema,
  ProblemDetailsSchema,
  ReadinessResponseSchema,
  ReplacePortfolioTransactionSchema,
  GoalPageSchema,
  GoalProjectionRequestSchema,
  GoalProjectionSchema,
  GoalSchema,
  GoalStatusSchema,
  ConsentListSchema,
  OnboardingSchema,
  RecordConsentSchema,
  ReplaceGoalSchema,
  ReplaceSettingsSchema,
  SettingsSchema,
  UpdateOnboardingSchema,
  RiskAssessmentPageSchema,
  RiskAssessmentSchema,
  RiskQuestionnaireSchema,
  SignInOptionsSchema,
} from "./schemas.js";

function toOpenApiSchema(schema: ZodType): Record<string, unknown> {
  const jsonSchema = z.toJSONSchema(schema, {
    target: "draft-2020-12",
  });
  const { $schema, ...componentSchema } = jsonSchema;

  void $schema;
  return componentSchema;
}

function problemResponse(description: string) {
  return {
    description,
    content: {
      "application/problem+json": {
        schema: { $ref: "#/components/schemas/ProblemDetails" },
      },
    },
  };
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
    // Every operation needs a session unless it says otherwise.
    security: [{ session: [] }],
    paths: {
      "/v1": {
        get: {
          operationId: "getApiMetadata",
          security: [],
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
          security: [],
          summary: "Check API process health",
          responses: {
            "200": {
              description: "The API process is healthy",
              headers: { "X-Iuno-Release": { description: "The commit that runs, where the API knows it", schema: { type: "string", pattern: "^[0-9a-f]{40}$" } } },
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
          security: [],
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
      "/v1/sign-in-options": {
        get: {
          operationId: "getSignInOptions",
          security: [],
          summary: "Get the ways to sign in at `/api/auth`",
          responses: {
            "200": {
              description: "Available ways to sign in",
              content: { "application/json": { schema: { $ref: "#/components/schemas/SignInOptions" } } },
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
      "/v1/profile/financial-baselines": {
        get: {
          operationId: "listFinancialBaselines",
          summary: "List every version of the financial baseline, newest first",
          parameters: [
            { $ref: "#/components/parameters/Cursor" },
            { $ref: "#/components/parameters/Limit" },
          ],
          responses: {
            "200": {
              description: "Financial baseline versions",
              content: { "application/json": { schema: { $ref: "#/components/schemas/FinancialBaselinePage" } } },
            },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
        post: {
          operationId: "createFinancialBaseline",
          summary: "Add a version of the financial baseline, which closes the previous one",
          description: "A budget above the monthly surplus is accepted with a warning. `If-Match` refers to the current version.",
          parameters: [
            { $ref: "#/components/parameters/IdempotencyKey" },
            { $ref: "#/components/parameters/IfMatch" },
          ],
          requestBody: {
            required: true,
            content: { "application/json": { schema: { $ref: "#/components/schemas/CreateFinancialBaseline" } } },
          },
          responses: {
            "201": {
              description: "Version added",
              headers: {
                ETag: { $ref: "#/components/headers/ETag" },
                "Idempotency-Replayed": { $ref: "#/components/headers/IdempotencyReplayed" },
              },
              content: { "application/json": { schema: { $ref: "#/components/schemas/FinancialBaseline" } } },
            },
            "400": { $ref: "#/components/responses/ValidationProblem" },
            "409": { $ref: "#/components/responses/ConflictProblem" },
            "412": { $ref: "#/components/responses/PreconditionProblem" },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/profile/financial-baselines/current": {
        get: {
          operationId: "getCurrentFinancialBaseline",
          summary: "Get the financial baseline in effect; 404 until the first one is recorded",
          responses: {
            "200": {
              description: "Current version",
              headers: { ETag: { $ref: "#/components/headers/ETag" } },
              content: { "application/json": { schema: { $ref: "#/components/schemas/FinancialBaseline" } } },
            },
            "404": { $ref: "#/components/responses/Problem" },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/risk-assessments/questionnaire": {
        get: {
          operationId: "getRiskQuestionnaire",
          summary: "Get the questions to answer for a risk assessment",
          responses: {
            "200": {
              description: "Current questionnaire",
              content: { "application/json": { schema: { $ref: "#/components/schemas/RiskQuestionnaire" } } },
            },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/risk-assessments": {
        get: {
          operationId: "listRiskAssessments",
          summary: "List every version of the risk assessment, newest first",
          parameters: [
            { $ref: "#/components/parameters/Cursor" },
            { $ref: "#/components/parameters/Limit" },
          ],
          responses: {
            "200": {
              description: "Risk assessment versions",
              content: { "application/json": { schema: { $ref: "#/components/schemas/RiskAssessmentPage" } } },
            },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
        post: {
          operationId: "createRiskAssessment",
          summary: "Score the answers and make the result the current risk assessment",
          description: "Scores are always calculated here. A missing or unknown answer is reported at `body.answers.<question ID>`. `If-Match` refers to the current version.",
          parameters: [
            { $ref: "#/components/parameters/IdempotencyKey" },
            { $ref: "#/components/parameters/IfMatch" },
          ],
          requestBody: {
            required: true,
            content: { "application/json": { schema: { $ref: "#/components/schemas/CreateRiskAssessment" } } },
          },
          responses: {
            "201": {
              description: "Assessment recorded",
              headers: {
                ETag: { $ref: "#/components/headers/ETag" },
                "Idempotency-Replayed": { $ref: "#/components/headers/IdempotencyReplayed" },
              },
              content: { "application/json": { schema: { $ref: "#/components/schemas/RiskAssessment" } } },
            },
            "400": { $ref: "#/components/responses/ValidationProblem" },
            "409": { $ref: "#/components/responses/ConflictProblem" },
            "412": { $ref: "#/components/responses/PreconditionProblem" },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/risk-assessments/current": {
        get: {
          operationId: "getCurrentRiskAssessment",
          summary: "Get the risk assessment in effect; 404 until the first one is recorded",
          responses: {
            "200": {
              description: "Current version",
              headers: { ETag: { $ref: "#/components/headers/ETag" } },
              content: { "application/json": { schema: { $ref: "#/components/schemas/RiskAssessment" } } },
            },
            "404": { $ref: "#/components/responses/Problem" },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/consents": {
        get: {
          operationId: "listConsents",
          summary: "List what the user agreed to and which texts apply now",
          responses: {
            "200": { description: "ConsentList", content: { "application/json": { schema: { $ref: "#/components/schemas/ConsentList" } } } },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
        post: {
          operationId: "recordConsent",
          summary: "Grant or withdraw a consent",
          description: "Withdrawing also ends the consents that build on it: `privacy_notice` ends every AI consent, `ai_processing` ends `ai_journal_processing` of the same provider. Granting again brings back only the named one.",
          parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
          requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/RecordConsent" } } } },
          responses: {
            "200": { description: "ConsentList", headers: { "Idempotency-Replayed": { $ref: "#/components/headers/IdempotencyReplayed" } }, content: { "application/json": { schema: { $ref: "#/components/schemas/ConsentList" } } } },
            "400": { $ref: "#/components/responses/ValidationProblem" },
            "409": { $ref: "#/components/responses/ConflictProblem" },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/settings": {
        get: {
          operationId: "getSettings",
          summary: "Get the investment preferences; version 0 has the defaults",
          responses: {
            "200": { description: "Settings", headers: { ETag: { $ref: "#/components/headers/ETag" } }, content: { "application/json": { schema: { $ref: "#/components/schemas/Settings" } } } },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
        put: {
          operationId: "replaceSettings",
          summary: "Replace the investment preferences",
          parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }, { $ref: "#/components/parameters/IfMatch" }],
          requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/ReplaceSettings" } } } },
          responses: {
            "200": { description: "Settings", headers: { ETag: { $ref: "#/components/headers/ETag" }, "Idempotency-Replayed": { $ref: "#/components/headers/IdempotencyReplayed" } }, content: { "application/json": { schema: { $ref: "#/components/schemas/Settings" } } } },
            "400": { $ref: "#/components/responses/ValidationProblem" },
            "409": { $ref: "#/components/responses/ConflictProblem" },
            "412": { $ref: "#/components/responses/PreconditionProblem" },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/onboarding": {
        get: {
          operationId: "getOnboarding",
          summary: "Get the onboarding steps, where to continue, and what is missing",
          responses: {
            "200": { description: "Onboarding", headers: { ETag: { $ref: "#/components/headers/ETag" } }, content: { "application/json": { schema: { $ref: "#/components/schemas/Onboarding" } } } },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
        patch: {
          operationId: "updateOnboarding",
          summary: "Remember the current step or finish the onboarding",
          description: "A step opens when the steps before it are done. Finishing needs a complete profile.",
          parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }, { $ref: "#/components/parameters/IfMatch" }],
          requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/UpdateOnboarding" } } } },
          responses: {
            "200": { description: "Onboarding", headers: { ETag: { $ref: "#/components/headers/ETag" }, "Idempotency-Replayed": { $ref: "#/components/headers/IdempotencyReplayed" } }, content: { "application/json": { schema: { $ref: "#/components/schemas/Onboarding" } } } },
            "400": { $ref: "#/components/responses/ValidationProblem" },
            "409": { $ref: "#/components/responses/ConflictProblem" },
            "412": { $ref: "#/components/responses/PreconditionProblem" },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/goals": {
        get: {
          operationId: "listGoals",
          summary: "List goals with their progress, most important first",
          description: "Archived goals are only listed with `status=archived`. Offer `status=active` for new recommendations.",
          parameters: [
            { name: "status", in: "query", schema: { $ref: "#/components/schemas/GoalStatus" } },
            { $ref: "#/components/parameters/Cursor" },
            { $ref: "#/components/parameters/Limit" },
          ],
          responses: {
            "200": { description: "Goals", content: { "application/json": { schema: { $ref: "#/components/schemas/GoalPage" } } } },
             default: { $ref: "#/components/responses/Problem" },
          },
        },
        post: {
          operationId: "createGoal",
          summary: "Create a goal",
          parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
          requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CreateGoal" } } } },
          responses: {
            "201": { description: "Goal created", headers: { ETag: { $ref: "#/components/headers/ETag" }, "Idempotency-Replayed": { $ref: "#/components/headers/IdempotencyReplayed" } }, content: { "application/json": { schema: { $ref: "#/components/schemas/Goal" } } } },
            "400": { $ref: "#/components/responses/ValidationProblem" }, "409": { $ref: "#/components/responses/ConflictProblem" }, default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/goals/{goalId}": {
        parameters: [{ name: "goalId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        get: {
          operationId: "getGoal",
          summary: "Get a goal, also when it is archived",
          responses: {
            "200": { description: "Goal", headers: { ETag: { $ref: "#/components/headers/ETag" } }, content: { "application/json": { schema: { $ref: "#/components/schemas/Goal" } } } },
            "404": { $ref: "#/components/responses/Problem" }, default: { $ref: "#/components/responses/Problem" },
          },
        },
        put: {
          operationId: "replaceGoal",
          summary: "Replace a goal; an archived goal is restored",
          parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }, { $ref: "#/components/parameters/IfMatch" }],
          requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/ReplaceGoal" } } } },
          responses: {
            "200": { description: "Goal replaced", headers: { ETag: { $ref: "#/components/headers/ETag" }, "Idempotency-Replayed": { $ref: "#/components/headers/IdempotencyReplayed" } }, content: { "application/json": { schema: { $ref: "#/components/schemas/Goal" } } } },
            "400": { $ref: "#/components/responses/ValidationProblem" }, "404": { $ref: "#/components/responses/Problem" }, "409": { $ref: "#/components/responses/ConflictProblem" }, "412": { $ref: "#/components/responses/PreconditionProblem" }, default: { $ref: "#/components/responses/Problem" },
          },
        },
        delete: {
          operationId: "archiveGoal",
          summary: "Archive a goal; nothing is deleted and its transactions stay linked",
          parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }, { $ref: "#/components/parameters/IfMatch" }],
          responses: {
            "204": { description: "Goal archived" },
            "404": { $ref: "#/components/responses/Problem" }, "409": { $ref: "#/components/responses/ConflictProblem" }, "412": { $ref: "#/components/responses/PreconditionProblem" }, default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/goals/{goalId}/projection": {
        parameters: [{ name: "goalId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        post: {
          operationId: "projectGoal",
          summary: "Calculate another contribution, date, or return without storing it",
          requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/GoalProjectionRequest" } } } },
          responses: {
            "200": { description: "Projection", content: { "application/json": { schema: { $ref: "#/components/schemas/GoalProjection" } } } },
            "400": { $ref: "#/components/responses/ValidationProblem" }, "404": { $ref: "#/components/responses/Problem" }, default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      ...instrumentPaths,
      ...pricePaths,
      ...corporateActionPaths,
      ...dataSourcePaths,
      ...decisionPaths,
      ...behaviorPaths,
      ...outcomeReviewPaths,
      ...syncPaths,
      ...watchlistPaths,
      ...pushPaths,
      ...privacyPaths,
      ...productEventPaths,
      ...healthPaths,
      ...scenarioPaths,
      ...recommendationPaths,
      ...aiPaths,
      ...assistantPaths,
      "/v1/portfolio/summary": {
        get: {
          operationId: "getPortfolioSummary",
          summary: "Get the portfolio summary, now or at a moment in the past",
          description: "Calculated from every active entry. With `asOf`, later entries and prices are left out, and `allocationDrift` is null because earlier targets are not kept.",
          parameters: [
            { name: "asOf", in: "query", description: "Not in the future.", schema: { type: "string", format: "date-time" } },
          ],
          responses: {
            "200": {
              description: "Point-in-time portfolio summary",
              content: { "application/json": { schema: { $ref: "#/components/schemas/PortfolioSummary" } } },
            },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/portfolio/performance": {
        get: {
          operationId: "getPortfolioPerformance",
          summary: "Get the value per day and the return, without the effect of deposits",
          description: "Calculated from the ledger as it is now, so corrections count at once. `priceCoverage` tells on which days the value is an estimate.",
          parameters: [
            { name: "period", in: "query", schema: { type: "string", enum: PerformancePeriodSchema.options, default: "all" } },
          ],
          responses: {
            "200": {
              description: "Values and figures of the period",
              content: { "application/json": { schema: { $ref: "#/components/schemas/PortfolioPerformance" } } },
            },
            "400": { $ref: "#/components/responses/ValidationProblem" },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/portfolio/contributions": {
        get: {
          operationId: "getPortfolioContributions",
          summary: "Get the deposits per month and how many months in a row had one",
          description: "Months are calendar months in Jakarta. Only deposits count, not purchases or withdrawals.",
          responses: {
            "200": {
              description: "The last twelve months",
              content: { "application/json": { schema: { $ref: "#/components/schemas/PortfolioContributions" } } },
            },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/portfolio/transactions": {
        get: {
          operationId: "listPortfolioTransactions",
          summary: "List portfolio ledger entries, the latest first",
          parameters: [
            { name: "type", in: "query", description: "Repeat it for several types.", style: "form", explode: true, schema: { type: "array", items: { $ref: "#/components/schemas/PortfolioTransactionType" } } },
            { name: "instrumentId", in: "query", schema: { type: "string", format: "uuid" } },
            { name: "goalId", in: "query", description: "Only entries linked to this goal.", schema: { type: "string", format: "uuid" } },
            { name: "recommendationId", in: "query", description: "Only entries that follow this recommendation.", schema: { type: "string", format: "uuid" } },
            { name: "from", in: "query", description: "First day, as a date in Jakarta.", schema: { type: "string", format: "date" } },
            { name: "to", in: "query", description: "Last day, as a date in Jakarta.", schema: { type: "string", format: "date" } },
            { name: "status", in: "query", schema: { type: "string", enum: ["active", "voided", "all"], default: "active" } },
            { name: "search", in: "query", description: "Part of the notes, in any letter case.", schema: { type: "string", minLength: 1, maxLength: 100 } },
            { $ref: "#/components/parameters/Cursor" },
            { $ref: "#/components/parameters/Limit" },
          ],
          responses: {
            "200": {
              description: "Portfolio transactions",
              content: { "application/json": { schema: { $ref: "#/components/schemas/PortfolioTransactionPage" } } },
            },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
        post: {
          operationId: "createPortfolioTransaction",
          summary: "Append an idempotent portfolio transaction",
          parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }],
          requestBody: {
            required: true,
            content: { "application/json": { schema: { $ref: "#/components/schemas/CreatePortfolioTransaction" } } },
          },
          responses: {
            "201": {
              description: "Transaction created",
              headers: {
                ETag: { $ref: "#/components/headers/ETag" },
                "Idempotency-Replayed": { $ref: "#/components/headers/IdempotencyReplayed" },
              },
              content: { "application/json": { schema: { $ref: "#/components/schemas/PortfolioTransaction" } } },
            },
            "400": { $ref: "#/components/responses/ValidationProblem" },
            "409": { $ref: "#/components/responses/ConflictProblem" },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      "/v1/portfolio/transactions/{transactionId}": {
        get: {
          operationId: "getPortfolioTransaction",
          summary: "Get one portfolio ledger entry with its history and ETag",
          parameters: [{ $ref: "#/components/parameters/TransactionId" }],
          responses: {
            "200": {
              description: "Portfolio transaction",
              headers: { ETag: { $ref: "#/components/headers/ETag" } },
              content: { "application/json": { schema: { $ref: "#/components/schemas/PortfolioTransactionDetail" } } },
            },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
        put: {
          operationId: "replacePortfolioTransaction",
          summary: "Correct an active portfolio transaction",
          parameters: [
            { $ref: "#/components/parameters/TransactionId" },
            { $ref: "#/components/parameters/IdempotencyKey" },
            { $ref: "#/components/parameters/IfMatch" },
          ],
          requestBody: {
            required: true,
            content: { "application/json": { schema: { $ref: "#/components/schemas/ReplacePortfolioTransaction" } } },
          },
          responses: {
            "200": {
              description: "Transaction corrected",
              headers: {
                ETag: { $ref: "#/components/headers/ETag" },
                "Idempotency-Replayed": { $ref: "#/components/headers/IdempotencyReplayed" },
              },
              content: { "application/json": { schema: { $ref: "#/components/schemas/PortfolioTransaction" } } },
            },
            "400": { $ref: "#/components/responses/ValidationProblem" },
            "409": { $ref: "#/components/responses/ConflictProblem" },
            "412": { $ref: "#/components/responses/PreconditionProblem" },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
        delete: {
          operationId: "voidPortfolioTransaction",
          summary: "Void a portfolio transaction without erasing its audit history",
          parameters: [
            { $ref: "#/components/parameters/TransactionId" },
            { $ref: "#/components/parameters/IdempotencyKey" },
            { $ref: "#/components/parameters/IfMatch" },
          ],
          responses: {
            "204": { description: "Transaction voided" },
            "400": { $ref: "#/components/responses/ValidationProblem" },
            "409": { $ref: "#/components/responses/ConflictProblem" },
            "412": { $ref: "#/components/responses/PreconditionProblem" },
            default: { $ref: "#/components/responses/Problem" },
          },
        },
      },
      ...importPaths,
    },
    components: {
      securitySchemes: {
        session: {
          type: "apiKey",
          in: "cookie",
          name: "iuno.session_token",
          description: "Set by signing in at `/api/auth`; named `__Secure-iuno.session_token` over HTTPS. Changes also need an allowed `Origin` header.",
        },
      },
      parameters: {
        TransactionId: {
          name: "transactionId",
          in: "path",
          required: true,
          schema: { type: "string", format: "uuid" },
        },
        Cursor: {
          name: "cursor",
          in: "query",
          required: false,
          description: "`pageInfo.nextCursor` of the previous page",
          schema: toOpenApiSchema(CursorTokenSchema),
        },
        Limit: {
          name: "limit",
          in: "query",
          required: false,
          schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE },
        },
        IdempotencyKey: {
          name: "Idempotency-Key",
          in: "header",
          required: true,
          description: "Unique per intended change. Repeating a request with the same key within 24 hours returns the first successful response.",
          schema: toOpenApiSchema(IdempotencyKeySchema),
        },
        IfMatch: {
          name: "If-Match",
          in: "header",
          required: false,
          description: "ETag of the version being changed. The change is rejected when a newer version exists.",
          schema: { type: "string" },
        },
      },
      headers: {
        ETag: {
          description: "Version of the resource, equal to its quoted `version` field",
          schema: { type: "string" },
        },
        IdempotencyReplayed: {
          description: "`true` when this is the stored response of an earlier request",
          schema: { type: "string", enum: ["true", "false"] },
        },
      },
      responses: {
        ValidationProblem: problemResponse("VALIDATION_ERROR: a field or the Idempotency-Key header is missing or invalid"),
        ConflictProblem: problemResponse("IDEMPOTENCY_CONFLICT: the key was used for a different request. IDEMPOTENCY_IN_PROGRESS: the first request is still running; retry after `Retry-After` seconds. PORTFOLIO_CONFLICT: the ledger does not allow the change. PROFILE_INCOMPLETE: `errors` names every part of the profile that is missing or outdated. JOB_CONFLICT: the state of the job does not allow this. SIGNAL_CONFLICT: a newer signal of the same kind counts already. REVIEW_CONFLICT: the review is completed"),
        PreconditionProblem: problemResponse("PRECONDITION_FAILED: `If-Match` does not match the current version"),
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
        SignInOptions: toOpenApiSchema(SignInOptionsSchema),
        ProblemDetails: toOpenApiSchema(ProblemDetailsSchema),
        CreateFinancialBaseline: toOpenApiSchema(CreateFinancialBaselineSchema),
        FinancialBaseline: toOpenApiSchema(FinancialBaselineSchema),
        FinancialBaselinePage: toOpenApiSchema(FinancialBaselinePageSchema),
        ConsentList: toOpenApiSchema(ConsentListSchema),
        RecordConsent: toOpenApiSchema(RecordConsentSchema),
        Settings: toOpenApiSchema(SettingsSchema),
        ReplaceSettings: toOpenApiSchema(ReplaceSettingsSchema),
        Onboarding: toOpenApiSchema(OnboardingSchema),
        UpdateOnboarding: toOpenApiSchema(UpdateOnboardingSchema),
        GoalStatus: toOpenApiSchema(GoalStatusSchema),
        CreateGoal: toOpenApiSchema(CreateGoalSchema),
        ReplaceGoal: toOpenApiSchema(ReplaceGoalSchema),
        Goal: toOpenApiSchema(GoalSchema),
        GoalPage: toOpenApiSchema(GoalPageSchema),
        GoalProjectionRequest: toOpenApiSchema(GoalProjectionRequestSchema),
        GoalProjection: toOpenApiSchema(GoalProjectionSchema),
        RiskQuestionnaire: toOpenApiSchema(RiskQuestionnaireSchema),
        CreateRiskAssessment: toOpenApiSchema(CreateRiskAssessmentSchema),
        RiskAssessment: toOpenApiSchema(RiskAssessmentSchema),
        RiskAssessmentPage: toOpenApiSchema(RiskAssessmentPageSchema),
        CreatePortfolioTransaction: toOpenApiSchema(CreatePortfolioTransactionSchema),
        ReplacePortfolioTransaction: toOpenApiSchema(ReplacePortfolioTransactionSchema),
        PortfolioTransaction: toOpenApiSchema(PortfolioTransactionSchema),
        PortfolioTransactionType: toOpenApiSchema(PortfolioTransactionTypeSchema),
        PortfolioTransactionDetail: toOpenApiSchema(PortfolioTransactionDetailSchema),
        PortfolioTransactionPage: toOpenApiSchema(PortfolioTransactionPageSchema),
        PortfolioSummary: toOpenApiSchema(PortfolioSummarySchema),
        PortfolioPerformance: toOpenApiSchema(PortfolioPerformanceSchema),
        PortfolioContributions: toOpenApiSchema(PortfolioContributionsSchema),
        ...Object.fromEntries(Object.entries({ ...importSchemas, ...instrumentSchemas, ...priceSchemas, ...corporateActionSchemas, ...dataSourceSchemas, ...watchlistSchemas, ...pushSchemas, ...privacySchemas, ...productEventSchemas, ...healthSchemas, ...scenarioSchemas, ...recommendationSchemas, ...decisionSchemas, ...behaviorSchemas, ...outcomeReviewSchemas, ...syncSchemas, ...aiSchemas, ...assistantSchemas }).map(([name, schema]) => [name, toOpenApiSchema(schema)])),
      },
    },
  } as const;
}

export type IunoOpenApiDocument = ReturnType<typeof createOpenApiDocument>;
