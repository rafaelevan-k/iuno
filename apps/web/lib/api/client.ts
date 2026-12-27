import {
  CursorPaginationQuerySchema,
  ProblemDetailsSchema,
  type CursorPageInfo,
  type ProblemCode,
  type ProblemDetails,
} from "@iuno/contracts";
import { reportAnswer } from "@/lib/offline/connection";
import { recordRequest, reportError } from "@/lib/telemetry";
import { KEPT_AT } from "@/service-worker/shared";
import { ACCEPT, takeEarly, TIMEOUT_MS } from "./early";

/** Our own address: `next.config.ts` passes it on, so the session cookie stays first-party. */
export const API_BASE = "/api";

/** The API's own codes, plus what only the browser can notice. */
export type ApiErrorCode = ProblemCode | "NETWORK" | "TIMEOUT" | "INVALID_RESPONSE" | "UNKNOWN";

/** Nobody answered, or only something in between. It says nothing about the request itself. */
export const isUnreachable = (error: unknown) => error instanceof IunoApiError && (error.code === "NETWORK" || error.code === "TIMEOUT" || error.code === "SERVICE_UNAVAILABLE");

/** `describeApiError` turns this into text for the page. */
export class IunoApiError extends Error {
  readonly problem: ProblemDetails | undefined;
  /** Seconds to wait, when the API said so. */
  readonly retryAfter: number | undefined;

  constructor(readonly code: ApiErrorCode, readonly status: number, details: { problem?: ProblemDetails; retryAfter?: number } = {}) {
    super(`${code} (${status})`);
    this.name = "IunoApiError";
    this.problem = details.problem;
    this.retryAfter = details.retryAfter;
  }
}

type ResponseSchema<Output> = { safeParse: (value: unknown) => { success: true; data: Output } | { success: false } };

async function readProblem(response: Response): Promise<IunoApiError> {
  // Our API always explains itself, so a bare 5xx comes from the proxy: the API is not running.
  const problem = ProblemDetailsSchema.safeParse(await response.json().catch(() => null)).data;
  const retryAfter = Number(response.headers.get("Retry-After") ?? NaN);
  return new IunoApiError(problem?.code ?? (response.status >= 500 ? "SERVICE_UNAVAILABLE" : "UNKNOWN"), response.status, {
    ...(problem ? { problem } : {}),
    ...(Number.isFinite(retryAfter) ? { retryAfter } : {}),
  });
}

/**
 * Every response is checked against its contract, so a page never renders data
 * of the wrong shape. Pass `null` as the schema when there is no content.
 */
export async function apiRequest<Output>(path: string, schema: ResponseSchema<Output> | null, init: RequestInit = {}): Promise<Output> {
  const { method = "GET" } = init;
  // The server, the work it starts, and the request to the AI all go by this ID. Not every browser makes one over plain HTTP.
  const early = method === "GET" ? takeEarly(path) : undefined;
  const traceId = early ? early.traceId : crypto.randomUUID?.();
  const startedAt = early?.startedAt ?? Date.now();
  const measure = (answer: { status?: number; errorCode?: string }) => { if (traceId) recordRequest({ traceId, method, address: path, startedAt, durationMs: Date.now() - startedAt, ...answer }); };
  try {
    const response = await (early?.answer ?? fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        Accept: ACCEPT,
        ...(init.body == null ? {} : { "Content-Type": "application/json" }),
        ...(traceId && { "X-Request-Id": traceId }),
        ...init.headers,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }));
    // The service worker also answers without a connection.
    const isKept = response.headers.has(KEPT_AT);
    if (!isKept) measure({ status: response.status });
    if (!response.ok) throw await readProblem(response);
    if (!isKept) reportAnswer();
    if (schema === null) return undefined as Output;

    const body = schema.safeParse(await response.json().catch((error: unknown) => {
      if (error instanceof SyntaxError) return undefined;
      throw error;
    }));
    if (!body.success) throw new IunoApiError("INVALID_RESPONSE", response.status);
    return body.data;
  } catch (error) {
    const failure = error instanceof IunoApiError ? error : new IunoApiError((error as Error | null)?.name === "TimeoutError" ? "TIMEOUT" : "NETWORK", 0);
    if (!isUnreachable(failure)) reportAnswer();
    if (failure.status === 0) measure({ errorCode: failure.code });
    // The server is content with this answer, so only the browser can tell.
    if (failure.code === "INVALID_RESPONSE") reportError(failure, { traceId });
    throw failure;
  }
}

/** For what the user has not recorded yet: a 404 is an answer, not a failure. */
export async function nullWhenMissing<Output>(request: Promise<Output>): Promise<Output | null> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof IunoApiError && error.code === "RESOURCE_NOT_FOUND") return null;
    throw error;
  }
}

/**
 * `idempotencyKey` identifies one intended change. Reuse it when the same
 * change is sent again, for example after the connection dropped. `version` is
 * the one the user was looking at, so a newer change is not overwritten.
 */
export function mutationHeaders(idempotencyKey: string, version?: number): Record<string, string> {
  return { "Idempotency-Key": idempotencyKey, ...(version === undefined ? {} : { "If-Match": `"${version}"` }) };
}

/** Adds the paging query. An invalid page size or cursor throws here instead of at the API. */
export function pagePath(path: string, page: { cursor?: string | null; limit?: number } = {}): string {
  const { cursor, limit } = CursorPaginationQuerySchema.parse({ limit: page.limit, ...(page.cursor ? { cursor: page.cursor } : {}) });
  return `${path}?${new URLSearchParams({ limit: String(limit), ...(cursor ? { cursor } : {}) })}`;
}

/** For `getNextPageParam`: `null` ends the list. */
export const nextCursor = (page: { pageInfo: CursorPageInfo }) => page.pageInfo.hasNextPage ? page.pageInfo.nextCursor : null;
