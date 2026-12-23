import type { ZodType } from "zod";

import {
  CreateInstrumentSchema,
  InstrumentMergeSchema,
  InstrumentPageSchema,
  InstrumentSchema,
  InstrumentSortSchema,
  MergeInstrumentSchema,
  MetadataStatusSchema,
  PriceQualitySchema,
  UpdateInstrumentSchema,
} from "./instruments.js";
import { InstrumentComparisonSchema, MAXIMUM_COMPARED, MINIMUM_COMPARED } from "./comparison.js";
import { InstrumentMetricsSchema } from "./metrics.js";
import { AssetClassSchema } from "./schemas.js";

const jsonOf = (name: string) => ({ "application/json": { schema: { $ref: `#/components/schemas/${name}` } } });
const problem = { $ref: "#/components/responses/Problem" };
const validationProblem = { $ref: "#/components/responses/ValidationProblem" };
const conflictProblem = { $ref: "#/components/responses/ConflictProblem" };
const idempotencyKey = { $ref: "#/components/parameters/IdempotencyKey" };
const ifMatch = { $ref: "#/components/parameters/IfMatch" };
const preconditionProblem = { $ref: "#/components/responses/PreconditionProblem" };
const headers = { ETag: { $ref: "#/components/headers/ETag" } };
const filter = (name: string, schema: object, description?: string) => ({ name, in: "query", ...(description === undefined ? {} : { description }), schema });
const text = { type: "string", minLength: 1, maxLength: 100 };

export const instrumentSchemas: Record<string, ZodType> = {
  Instrument: InstrumentSchema,
  InstrumentPage: InstrumentPageSchema,
  CreateInstrument: CreateInstrumentSchema,
  UpdateInstrument: UpdateInstrumentSchema,
  MergeInstrument: MergeInstrumentSchema,
  InstrumentMerge: InstrumentMergeSchema,
  InstrumentMetrics: InstrumentMetricsSchema,
  InstrumentComparison: InstrumentComparisonSchema,
};

export const instrumentPaths = {
  "/v1/instruments": {
    get: {
      operationId: "listInstruments",
      summary: "Search the instrument catalog",
      description: "Unknown facts are null. A limit such as `maxRiskLevel` never matches an instrument for which that fact is unknown.",
      parameters: [
        filter("search", text, "Part of the name, code, or issuer, in any letter case."),
        filter("assetClass", { type: "string", enum: AssetClassSchema.options }),
        filter("maxMinimumPurchase", { type: "string" }, "Decimal amount of money."),
        filter("maxRiskLevel", { type: "integer", minimum: 1, maximum: 7 }),
        filter("horizonMonths", { type: "integer", minimum: 0, maximum: 1200 }, "Fits a goal that is this many months away."),
        filter("issuer", text, "Part of the issuer or manager, in any letter case."),
        filter("status", { type: "string", enum: ["active", "suspended", "matured", "delisted", "unavailable", "all"], default: "active" }),
        filter("metadata", { type: "string", enum: MetadataStatusSchema.options }, "How much is known about the instrument."),
        filter("priceQuality", { type: "string", enum: PriceQualitySchema.options }),
        filter("sort", { type: "string", enum: InstrumentSortSchema.options, default: "name" }, "Unknown values come last."),
        { $ref: "#/components/parameters/Cursor" },
        { $ref: "#/components/parameters/Limit" },
      ],
      responses: { "200": { description: "Instruments", content: jsonOf("InstrumentPage") }, "400": validationProblem, default: problem },
    },
    post: {
      operationId: "createInstrument",
      summary: "Add an instrument by hand",
      description: "Facts need `metadataSource` and `metadataVerifiedOn`; what is left out stays unknown.",
      parameters: [idempotencyKey],
      requestBody: { required: true, content: jsonOf("CreateInstrument") },
      responses: { "201": { description: "Instrument created", headers, content: jsonOf("Instrument") }, "400": validationProblem, "409": conflictProblem, default: problem },
    },
  },
  "/v1/instruments/{instrumentId}": {
    parameters: [{ name: "instrumentId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
    get: {
      operationId: "getInstrument",
      summary: "Get one instrument with its ETag",
      description: "An instrument that was merged answers as the one that replaced it, so `id` can differ from the address.",
      responses: { "200": { description: "Instrument", headers, content: jsonOf("Instrument") }, "404": problem, default: problem },
    },
    patch: {
      operationId: "updateInstrument",
      summary: "Complete or correct an instrument",
      description: "Only what is given changes. Null makes a fact unknown again.",
      parameters: [idempotencyKey, ifMatch],
      requestBody: { required: true, content: jsonOf("UpdateInstrument") },
      responses: { "200": { description: "Instrument changed", headers, content: jsonOf("Instrument") }, "400": validationProblem, "404": problem, "409": conflictProblem, "412": preconditionProblem, default: problem },
    },
  },
  "/v1/instruments/compare": {
    get: {
      operationId: "compareInstruments",
      summary: "Put two to four instruments next to each other",
      description: "Every period ends on the last day for which all of them have a price. Different asset classes are not compared; other differences come back as issues. Nothing says which one is better.",
      parameters: [{
        name: "ids", in: "query", required: true, style: "form", explode: false,
        schema: { type: "array", items: { type: "string", format: "uuid" }, minItems: MINIMUM_COMPARED, maxItems: MAXIMUM_COMPARED, uniqueItems: true },
      }],
      responses: { "200": { description: "Comparison", content: jsonOf("InstrumentComparison") }, "400": validationProblem, default: problem },
    },
  },
  "/v1/instruments/{instrumentId}/metrics": {
    parameters: [{ name: "instrumentId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
    get: {
      operationId: "getInstrumentMetrics",
      summary: "Get what can be calculated about an instrument",
      description: "Which metrics there are depends on the asset class. One that lacks data says why instead of giving 0. Each value has the ID of a stored fact that never changes.",
      responses: { "200": { description: "Metrics", content: jsonOf("InstrumentMetrics") }, "404": problem, default: problem },
    },
  },
  "/v1/instruments/{instrumentId}/merge": {
    parameters: [{ name: "instrumentId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
    post: {
      operationId: "mergeInstrument",
      summary: "Merge a duplicate into another instrument",
      description: "Moves every own transaction, voided ones too, in one step. The duplicate leaves the catalog and cannot be brought back.",
      parameters: [idempotencyKey, ifMatch],
      requestBody: { required: true, content: jsonOf("MergeInstrument") },
      responses: { "200": { description: "The instrument that remains", content: jsonOf("InstrumentMerge") }, "400": validationProblem, "404": problem, "409": conflictProblem, "412": preconditionProblem, default: problem },
    },
  },
};
