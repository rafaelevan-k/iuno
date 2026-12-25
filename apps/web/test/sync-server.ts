import {
  PROBLEM_CODES,
  SyncBatchEnvelopeSchema,
  SyncBatchResultSchema,
  SyncOperationSchema,
  type ProblemCode,
  type SyncOperation,
  type SyncOperationResult,
  type ValidationIssue,
} from "@iuno/contracts";
import { http, HttpResponse, type HttpHandler } from "msw";
import { fixture } from "./fixtures";
import { problem } from "./problems";

export const failure = (id: string, code: ProblemCode, message: string, { issues = [], retry = false }: { issues?: ValidationIssue[]; retry?: boolean } = {}): SyncOperationResult =>
  ({ id, status: "failed", code, message, issues, retry });

const BATCH = "*/v1/sync/batch";

/** Answers a batch one operation at a time. `answer` leaves an operation to the next handler with `undefined`. */
export const batchHandler = (answer: (operation: SyncOperation) => SyncOperationResult | undefined): HttpHandler =>
  http.post(BATCH, async ({ request }) => {
    const { operations } = SyncBatchEnvelopeSchema.parse(await request.clone().json());
    const results = operations.map((operation) => {
      const parsed = SyncOperationSchema.safeParse(operation);
      return parsed.success ? answer(parsed.data) : failure(operation.id, PROBLEM_CODES.validationError, "One or more request fields are invalid.", { issues: parsed.error.issues.map(({ path, code, message }) => ({ path: path.map(String), code: String(code), message })) });
    });
    if (results.some((result) => result === undefined)) return undefined;
    return HttpResponse.json(fixture(SyncBatchResultSchema, { results: results as SyncOperationResult[] }));
  });
export const refuseBatch = (respond: (request: Request) => Response): HttpHandler => http.post(BATCH, ({ request }) => respond(request));

type Stored = { data: unknown; version: number; isLive: boolean };
/** What happens to a request: `lost` never arrives, and of `unheard` nobody gets the answer. */
export type Fate = "answered" | "lost" | "unheard" | "signed-out" | "too-large" | "busy";

/** Keeps what devices send by the same rules as the API, see docs/sync.md. */
export function syncServer() {
  const known = new Map<string, { content: string; result: SyncOperationResult }>();
  const server = {
    entries: new Map<string, Stored>(),
    /** Of every request that arrived. */
    batches: [] as SyncOperation[][],
    fate: (): Fate => "answered",
    /** What it does not accept, such as a sale of units that are not there. */
    refuse: (() => null) as (operation: SyncOperation) => SyncOperationResult | null,
    /** As if the user had chosen on another device. */
    settle(operationId: string) {
      const entry = known.get(operationId)!;
      const { entityId } = JSON.parse(entry.content) as SyncOperation;
      entry.result = { id: operationId, status: "completed", outcome: "server_kept", entityId, version: server.entries.get(entityId)?.version ?? null };
    },
    handler: http.post(BATCH, async ({ request }) => {
      const fate = server.fate();
      if (fate === "lost") return HttpResponse.error();
      if (fate === "signed-out") return problem(request, 401, PROBLEM_CODES.authenticationRequired, "Sign in to use this resource.");
      if (fate === "too-large") return problem(request, 413, PROBLEM_CODES.payloadTooLarge, "The request is too large.");
      if (fate === "busy") return problem(request, 500, PROBLEM_CODES.internalServerError, "An unexpected error occurred.");
      const operations = SyncBatchEnvelopeSchema.parse(await request.json()).operations.map((operation) => SyncOperationSchema.parse(operation));
      server.batches.push(operations);
      const results = new Map<string, SyncOperationResult>();
      for (let open = operations, progress = true; progress && open.length > 0;) {
        progress = false;
        open = open.filter((operation) => {
          const result = apply(operation);
          results.set(operation.id, result);
          if (result.status === "completed") progress = true;
          return result.status === "failed" || result.status === "waiting";
        });
      }
      if (fate === "unheard") return HttpResponse.error();
      return HttpResponse.json(fixture(SyncBatchResultSchema, { results: operations.map(({ id }) => results.get(id)!) }));
    }),
  };

  function apply(operation: SyncOperation): SyncOperationResult {
    const { id } = operation;
    const content = JSON.stringify(operation);
    const earlier = known.get(id);
    if (earlier) return earlier.content === content ? earlier.result : failure(id, PROBLEM_CODES.idempotencyConflict, "ID operasi ini sudah dipakai untuk perubahan lain.");
    const result = server.refuse(operation) ?? change(operation);
    if (result.status === "completed" || result.status === "conflict") known.set(id, { content, result });
    return result;
  }

  function change(operation: SyncOperation): SyncOperationResult {
    const { id, entityId } = operation;
    const store = (data: unknown, version: number, isLive = true): SyncOperationResult => {
      server.entries.set(entityId, { data, version, isLive });
      return { id, status: "completed", outcome: "applied", entityId, version };
    };
    const stored = server.entries.get(entityId);
    if (operation.operation === "create") return stored ? failure(id, PROBLEM_CODES.validationError, "ID ini sudah dipakai.") : store(operation.data, 1);
    let seen: number | null;
    if ("version" in operation.base) seen = operation.base.version;
    else {
      const base = known.get(operation.base.operationId)?.result;
      if (base?.status !== "completed") return { id, status: "waiting", waitingFor: operation.base.operationId };
      seen = base.outcome === "applied" ? base.version : null;
    }
    if (!stored) return failure(id, PROBLEM_CODES.resourceNotFound, "Data yang diubah tidak ditemukan.");
    if (operation.operation === "delete") {
      if (!stored.isLive) return { id, status: "completed", outcome: "applied", entityId, version: stored.version };
      return stored.version === seen ? store(stored.data, stored.version + 1, false) : { id, status: "conflict", entityId };
    }
    return stored.isLive && stored.version === seen ? store(operation.data, stored.version + 1) : { id, status: "conflict", entityId };
  }
  return server;
}
