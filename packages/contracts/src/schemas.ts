import { z } from "zod";

export const ApiMetadataSchema = z.strictObject({
  name: z.literal("Iuno Investment Assistant API"),
  apiVersion: z.literal("v1"),
  status: z.literal("available"),
});

export type ApiMetadata = z.infer<typeof ApiMetadataSchema>;

export const HealthResponseSchema = z.strictObject({
  status: z.literal("ok"),
  service: z.literal("iuno-api"),
  apiVersion: z.literal("v1"),
  timestamp: z.iso.datetime({ offset: true }),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

const problemCodeValues = [
  "ROUTE_NOT_FOUND",
  "MALFORMED_JSON",
  "VALIDATION_ERROR",
  "INVALID_CURSOR",
  "CORS_ORIGIN_DENIED",
  "RATE_LIMIT_EXCEEDED",
  "INTERNAL_SERVER_ERROR",
] as const;

export const ProblemCodeSchema = z.enum(problemCodeValues);
export type ProblemCode = z.infer<typeof ProblemCodeSchema>;

export const PROBLEM_CODES = {
  routeNotFound: "ROUTE_NOT_FOUND",
  malformedJson: "MALFORMED_JSON",
  validationError: "VALIDATION_ERROR",
  invalidCursor: "INVALID_CURSOR",
  corsOriginDenied: "CORS_ORIGIN_DENIED",
  rateLimitExceeded: "RATE_LIMIT_EXCEEDED",
  internalServerError: "INTERNAL_SERVER_ERROR",
} as const satisfies Record<string, ProblemCode>;

export const ValidationIssueSchema = z.strictObject({
  path: z.array(z.union([z.string(), z.number().int()])),
  code: z.string().min(1),
  message: z.string().min(1),
});

export type ValidationIssue = z.infer<typeof ValidationIssueSchema>;

export const ProblemDetailsSchema = z.strictObject({
  type: z.string().min(1),
  title: z.string().min(1),
  status: z.number().int().min(400).max(599),
  detail: z.string().min(1),
  instance: z.string().startsWith("/"),
  code: ProblemCodeSchema,
  errors: z.array(ValidationIssueSchema).min(1).optional(),
});

export type ProblemDetails = z.infer<typeof ProblemDetailsSchema>;

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export const CursorTokenSchema = z
  .string()
  .min(1)
  .max(1024)
  .regex(/^[A-Za-z0-9_-]+$/, "Cursor must be a base64url token");

const PageSizeSchema = z.preprocess(
  (value) => {
    if (typeof value === "string" && /^\d+$/.test(value)) {
      return Number(value);
    }

    return value;
  },
  z.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
);

export const CursorPaginationQuerySchema = z.strictObject({
  cursor: CursorTokenSchema.optional(),
  limit: PageSizeSchema,
});

export type CursorPaginationQuery = z.infer<
  typeof CursorPaginationQuerySchema
>;

export const CursorPageInfoSchema = z.strictObject({
  nextCursor: CursorTokenSchema.nullable(),
  hasNextPage: z.boolean(),
});

export type CursorPageInfo = z.infer<typeof CursorPageInfoSchema>;

export function createCursorPageSchema<ItemSchema extends z.ZodType>(
  itemSchema: ItemSchema,
) {
  return z.strictObject({
    items: z.array(itemSchema),
    pageInfo: CursorPageInfoSchema,
  });
}

export type CursorPage<Item> = {
  items: Item[];
  pageInfo: CursorPageInfo;
};

export const CursorPayloadSchema = z.strictObject({
  version: z.literal(1),
  values: z.array(z.string().min(1).max(256)).min(1).max(4),
});

export type CursorPayload = z.infer<typeof CursorPayloadSchema>;
