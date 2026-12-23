import type { ZodType } from "zod";

import { DataSourceOverviewSchema, ImportIndicatorsSchema, IndicatorHistorySchema, IndicatorImportResultSchema, IndicatorOverviewSchema, IndicatorSchema, IndicatorValueSchema, RecordIndicatorSchema } from "./data-sources.js";

const jsonOf = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
const problem = { $ref: "#/components/responses/Problem" };
const validationProblem = { $ref: "#/components/responses/ValidationProblem" };
const conflictProblem = { $ref: "#/components/responses/ConflictProblem" };
const idempotencyKey = { $ref: "#/components/parameters/IdempotencyKey" };

export const dataSourceSchemas: Record<string, ZodType> = {
  DataSourceOverview: DataSourceOverviewSchema,
  IndicatorOverview: IndicatorOverviewSchema,
  IndicatorHistory: IndicatorHistorySchema,
  IndicatorValue: IndicatorValueSchema,
  RecordIndicator: RecordIndicatorSchema,
  ImportIndicators: ImportIndicatorsSchema,
  IndicatorImportResult: IndicatorImportResultSchema,
};

export const dataSourcePaths = {
  "/v1/data-sources": {
    get: {
      operationId: "getDataSources",
      summary: "Which sources work, and which prices are out of date",
      responses: { "200": { description: "State of the sources", content: jsonOf("DataSourceOverview") }, default: problem },
    },
  },
  "/v1/indicators": {
    get: {
      operationId: "listIndicators",
      summary: "List the latest value of every indicator",
      responses: { "200": { description: "Indicators", content: jsonOf("IndicatorOverview") }, default: problem },
    },
    post: {
      operationId: "recordIndicator",
      summary: "Record the value of an indicator for one day",
      description: "Another value for the same day becomes a new version. The same value again answers 200 with the stored one.",
      parameters: [idempotencyKey],
      requestBody: { required: true, content: jsonOf("RecordIndicator") },
      responses: {
        "200": { description: "This value was already recorded", content: jsonOf("IndicatorValue") },
        "201": { description: "Value recorded", content: jsonOf("IndicatorValue") },
        "400": validationProblem, "409": conflictProblem, default: problem,
      },
    },
  },
  "/v1/indicators/{indicator}/values": {
    parameters: [{ name: "indicator", in: "path", required: true, schema: { type: "string", enum: IndicatorSchema.options } }],
    get: {
      operationId: "listIndicatorValues",
      summary: "List the values of one indicator, the latest day first",
      responses: { "200": { description: "Values", content: jsonOf("IndicatorHistory") }, "400": validationProblem, default: problem },
    },
  },
  "/v1/imports/indicators": {
    post: {
      operationId: "importIndicators",
      summary: "Store the indicators of a CSV file, all or none",
      parameters: [idempotencyKey],
      requestBody: { required: true, content: jsonOf("ImportIndicators") },
      responses: { "200": { description: "Values stored", content: jsonOf("IndicatorImportResult") }, "400": validationProblem, "409": conflictProblem, default: problem },
    },
  },
};
