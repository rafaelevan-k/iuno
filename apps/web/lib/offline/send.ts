import type { SyncOperationInput, SyncOperationResult } from "@iuno/contracts";
import type { Problem } from "./chain";
import { postponeOperations, settleOperations, takeOperations } from "./queue";

/** As many as the API takes at once. Not imported: that would bring all contracts into the service worker. */
export const MOST_AT_ONCE = 50;
/** A slow database needs time for each of them. What was done by then is not done again. */
const timeoutFor = (count: number) => 15_000 + count * 1000;

export type Answer =
  | { kind: "answered"; results: SyncOperationResult[] }
  /** Too much at once, or not understood. */
  | { kind: "refused"; problem: Problem }
  /** The server is there, but not now. */
  | { kind: "later"; problem: Problem; waitMs: number }
  | { kind: "signed-out" }
  /** It may have arrived. */
  | { kind: "unreachable"; isTimeout: boolean };

type ReadResults = (body: unknown) => SyncOperationResult[] | null;

/** Sends one batch. `readResults` says null when it does not know the answer. */
export async function postBatch(operations: readonly SyncOperationInput[], readResults: ReadResults): Promise<Answer> {
  let response: Response;
  let body: unknown;
  try {
    response = await fetch("/api/v1/sync/batch", {
      method: "POST",
      headers: { Accept: "application/json, application/problem+json", "Content-Type": "application/json", "X-Request-Id": crypto.randomUUID() },
      body: JSON.stringify({ operations }),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutFor(operations.length)),
    });
    body = await response.json().catch((error: unknown) => {
      if (error instanceof SyntaxError) return null;
      throw error;
    });
  } catch (error) {
    return { kind: "unreachable", isTimeout: (error as Error | null)?.name === "TimeoutError" };
  }
  const { code, detail } = (body ?? {}) as { code?: unknown; detail?: unknown };
  const problem: Problem = { code: typeof code === "string" ? code : "UNKNOWN", message: typeof detail === "string" ? detail : "", issues: [] };
  if (response.ok) {
    const results = readResults(body);
    return results ? { kind: "answered", results } : { kind: "later", problem: { ...problem, code: "INVALID_RESPONSE" }, waitMs: 0 };
  }
  if (response.status === 401) return { kind: "signed-out" };
  if (response.status === 400 || response.status === 413) return { kind: "refused", problem };
  // Our API always explains itself, so without a code something in between answered: the API is not running.
  if (typeof code !== "string" || code === "SERVICE_UNAVAILABLE") return { kind: "unreachable", isTimeout: false };
  return { kind: "later", problem, waitMs: Number(response.headers.get("Retry-After") ?? 0) * 1000 || 0 };
}

export type Sending = {
  /** `done` when everything that was due got an answer. */
  end: "done" | Exclude<Answer["kind"], "answered" | "refused">;
  results: SyncOperationResult[];
};

let turn: Promise<unknown> = Promise.resolve();
/** One at a time over all tabs and the service worker. The server would notice a repetition too; this saves it the work. */
function alone<Result>(work: () => Promise<Result>): Promise<Result> {
  if ("locks" in navigator) return navigator.locks.request("iuno-queue", work) as Promise<Result>;
  const result = turn.then(work);
  turn = result.catch(() => undefined);
  return result;
}

/** Fewer after a batch that was too large or took too long. */
let most = MOST_AT_ONCE;

/** Sends what waits, in the order in which it was made. `everything`: also what was to be tried later. */
export const sendQueue = (post: (operations: readonly SyncOperationInput[]) => Promise<Answer>, { everything = false } = {}): Promise<Sending> => alone(async () => {
  const results: SyncOperationResult[] = [];
  const asked = new Set<string>();
  for (;;) {
    const batch = await takeOperations({ most, except: asked, everything });
    if (batch.length === 0) return { end: "done", results };
    const answer = await post(batch);
    if (answer.kind === "answered") {
      await settleOperations(answer.results);
      results.push(...answer.results);
      for (const { id } of batch) asked.add(id);
      most = MOST_AT_ONCE;
      continue;
    }
    if (answer.kind === "refused" || answer.kind === "unreachable") most = Math.max(1, Math.ceil(batch.length / 2));
    if (answer.kind === "refused") {
      // By itself, so it is this one that the server does not want.
      if (batch.length === 1) await settleOperations([{ id: batch[0]!.id, status: "failed", retry: false, ...answer.problem } as SyncOperationResult]);
      continue;
    }
    if (answer.kind === "later") await postponeOperations(batch.map(({ id }) => id), answer.problem, answer.waitMs);
    return { end: answer.kind, results };
  }
});
