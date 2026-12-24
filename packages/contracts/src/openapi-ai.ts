import type { ZodType } from "zod";

import { AiModelListSchema, AiUsageSchema } from "./ai.js";

export const aiSchemas: Record<string, ZodType> = { AiModelList: AiModelListSchema, AiUsage: AiUsageSchema };

export const aiPaths = {
  "/v1/ai/models": {
    get: {
      operationId: "listAiModels",
      summary: "List the models that this server knows",
      description: "Says for each whether it can be chosen and what is missing. Choose one with `aiModel` and `aiBackupModel` in the settings. Keys and addresses are only known to the server and are never shown.",
      responses: {
        "200": { description: "All models, also those that cannot be used yet", content: { "application/json": { schema: { $ref: "#/components/schemas/AiModelList" } } } },
        default: { $ref: "#/components/responses/Problem" },
      },
    },
  },
  "/v1/ai/usage": {
    get: {
      operationId: "getAiUsage",
      summary: "Get what AI cost this month and what is left of the budget",
      description: "The budget holds for all providers together. Amounts are in rupiah and never hold what was asked or answered.",
      responses: {
        "200": { description: "Usage of the current month in Jakarta", content: { "application/json": { schema: { $ref: "#/components/schemas/AiUsage" } } } },
        default: { $ref: "#/components/responses/Problem" },
      },
    },
  },
};
