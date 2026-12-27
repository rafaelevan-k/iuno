import { IdempotencyKeySchema, PROBLEM_CODES, ProblemDetailsSchema, type ProblemCode, type ValidationIssue } from "@iuno/contracts";
import { HttpResponse } from "msw";
import { fixture } from "./fixtures";

export function problem(request: Request, status: number, code: ProblemCode, detail: string, options: { errors?: ValidationIssue[]; retryAfter?: number } = {}) {
  const body = fixture(ProblemDetailsSchema, {
    type: `urn:iuno:problem:${code.toLowerCase()}`,
    title: code,
    status,
    detail,
    instance: new URL(request.url).pathname,
    code,
    ...(options.errors ? { errors: options.errors } : {}),
  });
  return HttpResponse.json(body, {
    status,
    headers: { "Content-Type": "application/problem+json", ...(options.retryAfter ? { "Retry-After": String(options.retryAfter) } : {}) },
  });
}

export const invalid = (request: Request, errors: ValidationIssue[]) =>
  problem(request, 400, PROBLEM_CODES.validationError, "One or more request fields are invalid.", { errors });

export function rejectMissingKey(request: Request): Response | null {
  return IdempotencyKeySchema.safeParse(request.headers.get("Idempotency-Key")).success
    ? null
    : invalid(request, [{ path: ["headers", "idempotency-key"], code: "invalid_format", message: "A UUID is required" }]);
}

/** One page of `items`, as given; the cursor is the place of the next one. */
export function pageOf<Item>(request: Request, items: readonly Item[]) {
  const query = new URL(request.url).searchParams;
  const [start, limit] = [Number(query.get("cursor") ?? 0), Number(query.get("limit") ?? 20)];
  const hasNextPage = items.length > start + limit;
  return { items: items.slice(start, start + limit), pageInfo: { hasNextPage, nextCursor: hasNextPage ? String(start + limit) : null } };
}

type Issue = { path: PropertyKey[]; code?: string | undefined; message: string };
type BodySchema<Output> = { safeParse: (value: unknown) => { success: true; data: Output } | { success: false; error: { issues: Issue[] } } };

/** Rejects what the real API rejects: a missing key or a body outside the contract. */
export async function readMutation<Output>(request: Request, schema: BodySchema<Output>): Promise<Output | Response> {
  const rejected = rejectMissingKey(request);
  if (rejected) return rejected;
  const body = schema.safeParse(await request.json());
  return body.success ? body.data : invalid(request, body.error.issues.map(({ path, code = "custom", message }) => ({ path: ["body", ...path].map((key) => typeof key === "symbol" ? String(key) : key), code, message })));
}
