import type { ZodType } from "zod";

import { CreateProductEventSchema } from "./product-events.js";

export const productEventSchemas: Record<string, ZodType> = { CreateProductEvent: CreateProductEventSchema };

export const productEventPaths = {
  "/v1/product-events": {
    post: {
      operationId: "createProductEvent",
      summary: "Tell how Iuno is used",
      description: "Kept in Iuno's own database and passed on to nobody. Takes no idempotency key: the same event about the same subject is stored once.",
      requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CreateProductEvent" } } } },
      responses: { "204": { description: "Stored, now or before" }, "400": { $ref: "#/components/responses/ValidationProblem" }, default: { $ref: "#/components/responses/Problem" } },
    },
  },
};
