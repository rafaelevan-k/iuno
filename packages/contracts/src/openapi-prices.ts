import type { ZodType } from "zod";

import {
  CommitPriceImportSchema,
  PreviewPriceImportSchema,
  PriceImportPreviewSchema,
  PriceImportResultSchema,
  PriceSnapshotPageSchema,
  PriceSnapshotSchema,
  RecordPriceSchema,
} from "./prices.js";

const jsonOf = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
const problem = { $ref: "#/components/responses/Problem" };
const validationProblem = { $ref: "#/components/responses/ValidationProblem" };
const conflictProblem = { $ref: "#/components/responses/ConflictProblem" };
const idempotencyKey = { $ref: "#/components/parameters/IdempotencyKey" };

export const priceSchemas: Record<string, ZodType> = {
  RecordPrice: RecordPriceSchema,
  PriceSnapshot: PriceSnapshotSchema,
  PriceSnapshotPage: PriceSnapshotPageSchema,
  PreviewPriceImport: PreviewPriceImportSchema,
  PriceImportPreview: PriceImportPreviewSchema,
  CommitPriceImport: CommitPriceImportSchema,
  PriceImportResult: PriceImportResultSchema,
};

export const pricePaths = {
  "/v1/market-snapshots": {
    post: {
      operationId: "recordPrice",
      summary: "Record the closing price or NAV of one day",
      description: "A price that looks wrong is refused with `CONFIRMATION_REQUIRED` until `acceptWarnings` is true. Another price for the same day becomes a new version. The same price again answers 200 with the stored one.",
      parameters: [idempotencyKey],
      requestBody: { required: true, content: jsonOf("RecordPrice") },
      responses: {
        "200": { description: "This price was already recorded", content: jsonOf("PriceSnapshot") },
        "201": { description: "Price recorded", content: jsonOf("PriceSnapshot") },
        "400": validationProblem, "409": conflictProblem, default: problem,
      },
    },
  },
  "/v1/instruments/{instrumentId}/prices": {
    parameters: [{ name: "instrumentId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
    get: {
      operationId: "listInstrumentPrices",
      summary: "List recorded prices, the latest day first",
      parameters: [
        { name: "from", in: "query", description: "First day, as a date in Jakarta.", schema: { type: "string", format: "date" } },
        { name: "to", in: "query", description: "Last day, as a date in Jakarta.", schema: { type: "string", format: "date" } },
        { name: "versions", in: "query", description: "`all` also gives the prices that were corrected later.", schema: { type: "string", enum: ["latest", "all"], default: "latest" } },
        { $ref: "#/components/parameters/Cursor" },
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 500, default: 100 } },
      ],
      responses: { "200": { description: "Prices", content: jsonOf("PriceSnapshotPage") }, "400": validationProblem, "404": problem, default: problem },
    },
  },
  "/v1/imports/prices/preview": {
    post: {
      operationId: "previewPriceImport",
      summary: "Check a CSV file with prices without storing anything",
      requestBody: { required: true, content: jsonOf("PreviewPriceImport") },
      responses: { "200": { description: "What each row would do", content: jsonOf("PriceImportPreview") }, "400": validationProblem, "413": problem, default: problem },
    },
  },
  "/v1/imports/prices/commit": {
    post: {
      operationId: "commitPriceImport",
      summary: "Store the prices of a CSV file in one step",
      description: "Rows with an error are always left out, and rows with a warning unless `acceptRows` names them.",
      parameters: [idempotencyKey],
      requestBody: { required: true, content: jsonOf("CommitPriceImport") },
      responses: { "200": { description: "Prices stored", content: jsonOf("PriceImportResult") }, "400": validationProblem, "409": conflictProblem, "413": problem, default: problem },
    },
  },
};
