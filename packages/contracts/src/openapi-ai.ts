import type { ZodType } from "zod";

import { AiUsageSchema } from "./ai.js";

export const aiSchemas: Record<string, ZodType> = { AiUsage: AiUsageSchema };

export const aiPaths = {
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
