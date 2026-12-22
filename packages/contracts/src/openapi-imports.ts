import type { ZodType } from "zod";

import {
  CommitImportSchema,
  ImportBatchPageSchema,
  ImportBatchSchema,
  ImportMappingListSchema,
  ImportMappingSchema,
  ImportRowPageSchema,
  ImportRowStatusSchema,
  MAX_IMPORT_PAGE_SIZE,
  PreviewImportSchema,
  SaveImportMappingSchema,
} from "./imports.js";

const jsonOf = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
const problem = { $ref: "#/components/responses/Problem" };
const validationProblem = { $ref: "#/components/responses/ValidationProblem" };
const conflictProblem = { $ref: "#/components/responses/ConflictProblem" };
const idempotencyKey = { $ref: "#/components/parameters/IdempotencyKey" };
const idOf = (name: string) => ({ name, in: "path", required: true, schema: { type: "string", format: "uuid" } });

export const importSchemas: Record<string, ZodType> = {
  PreviewImport: PreviewImportSchema,
  ImportBatch: ImportBatchSchema,
  ImportBatchPage: ImportBatchPageSchema,
  CommitImport: CommitImportSchema,
  ImportRowPage: ImportRowPageSchema,
  SaveImportMapping: SaveImportMappingSchema,
  ImportMapping: ImportMappingSchema,
  ImportMappingList: ImportMappingListSchema,
};

export const importPaths = {
  "/v1/imports/transactions/template": {
    get: {
      operationId: "getImportTemplate",
      summary: "Download an empty CSV file with the columns that Iuno knows",
      responses: { "200": { description: "CSV file", content: { "text/csv": { schema: { type: "string" } } } }, default: problem },
    },
  },
  "/v1/imports/transactions/preview": {
    post: {
      operationId: "previewTransactionImport",
      summary: "Check a CSV file without adding anything to the ledger",
      description: "At most 2 MB and 5,000 rows. The preview can be used for 24 hours; read its rows separately.",
      parameters: [idempotencyKey],
      requestBody: { required: true, content: jsonOf("PreviewImport") },
      responses: {
        "201": { description: "What the file contains", content: jsonOf("ImportBatch") },
        "400": validationProblem,
        "409": conflictProblem,
        "413": problem,
        default: problem,
      },
    },
  },
  "/v1/imports/transactions/commit": {
    post: {
      operationId: "commitTransactionImport",
      summary: "Add the rows of a preview to the ledger, all or none",
      description: "Checked again against the ledger as it is now. A batch is added once: repeating this, also with another key, returns the same result. With 409 `PORTFOLIO_CONFLICT`, `errors` names the rows as `[\"body\", \"rows\", rowNumber]`.",
      parameters: [idempotencyKey],
      requestBody: { required: true, content: jsonOf("CommitImport") },
      responses: { "200": { description: "The committed import", content: jsonOf("ImportBatch") }, "400": validationProblem, "404": problem, "409": conflictProblem, default: problem },
    },
  },
  "/v1/imports": {
    get: {
      operationId: "listImports",
      summary: "List the committed imports, the latest first",
      parameters: [{ $ref: "#/components/parameters/Cursor" }, { $ref: "#/components/parameters/Limit" }],
      responses: { "200": { description: "Imports", content: jsonOf("ImportBatchPage") }, default: problem },
    },
  },
  "/v1/imports/{importId}/rollback": {
    post: {
      operationId: "rollBackImport",
      summary: "Void every transaction of an import",
      description: "Refused with 409 `PORTFOLIO_CONFLICT` when one of them was corrected (`corrected`) or a later sale needs its units (`needed_later`); `errors` names those transactions as `[\"transactions\", transactionId]`.",
      parameters: [idOf("importId"), idempotencyKey],
      responses: { "200": { description: "The import that was taken back", content: jsonOf("ImportBatch") }, "404": problem, "409": conflictProblem, default: problem },
    },
  },
  "/v1/imports/{importId}": {
    get: {
      operationId: "getImport",
      summary: "Get one import",
      parameters: [idOf("importId")],
      responses: { "200": { description: "Import", content: jsonOf("ImportBatch") }, "404": problem, default: problem },
    },
  },
  "/v1/imports/{importId}/rows": {
    get: {
      operationId: "listImportRows",
      summary: "List the rows of a preview in the order of the file",
      description: "Empty once the import was committed; its transactions are in the ledger then.",
      parameters: [
        idOf("importId"),
        { name: "status", in: "query", schema: { type: "string", enum: ImportRowStatusSchema.options } },
        { $ref: "#/components/parameters/Cursor" },
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: MAX_IMPORT_PAGE_SIZE, default: 100 } },
      ],
      responses: { "200": { description: "Rows", content: jsonOf("ImportRowPage") }, "404": problem, default: problem },
    },
  },
  "/v1/imports/mappings": {
    get: {
      operationId: "listImportMappings",
      summary: "List the saved file formats by source",
      responses: { "200": { description: "Mappings", content: jsonOf("ImportMappingList") }, default: problem },
    },
    post: {
      operationId: "saveImportMapping",
      summary: "Save the file format of a source, replacing an earlier one",
      parameters: [idempotencyKey],
      requestBody: { required: true, content: jsonOf("SaveImportMapping") },
      responses: { "200": { description: "Saved", content: jsonOf("ImportMapping") }, "400": validationProblem, "409": conflictProblem, default: problem },
    },
  },
  "/v1/imports/mappings/{mappingId}": {
    delete: {
      operationId: "deleteImportMapping",
      summary: "Delete a saved file format",
      parameters: [idOf("mappingId"), idempotencyKey],
      responses: { "204": { description: "Deleted" }, "400": validationProblem, "404": problem, "409": conflictProblem, default: problem },
    },
  },
};
