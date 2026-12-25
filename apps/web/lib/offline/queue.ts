import type { SyncOperationResult } from "@iuno/contracts";
import { liveQuery } from "dexie";
import type { Plan, Problem, Queued } from "./chain";
import type { OperationRow, OwnerRow } from "./database";
import { database, getOwner, inOrder, isStillOf, ownerFor, writeForSure } from "./device";
import { seal, unseal } from "./sealed";

/**
 * The changes that the server has not confirmed, in the order in which they
 * were made. Also runs in the service worker. See docs/offline.md.
 */
const { operations } = database;

/** After this many refusals the user is asked, instead of trying forever. */
export const MOST_ATTEMPTS = 8;
const FIRST_WAIT_MS = 30_000;
const LONGEST_WAIT_MS = 30 * 60_000;
const waitAfter = (attempts: number) => Math.min(FIRST_WAIT_MS * 2 ** (attempts - 1), LONGEST_WAIT_MS);

/** It builds on a change that neither this device nor the server has. */
const UNKNOWN_BASE: Problem = { code: "RESOURCE_NOT_FOUND", message: "", issues: [] };

const place = (id: string) => `operations:${id}`;
const problemPlace = (id: string) => `problems:${id}`;

async function read(owner: OwnerRow, rows: readonly OperationRow[]): Promise<Queued[]> {
  return Promise.all(rows.map(async ({ iv, content, problem, ...row }) => ({
    ...row,
    order: row.order!,
    ...await unseal(owner.key, place(row.id), { iv, content }) as Pick<Queued, "operation" | "seen">,
    problem: problem && await unseal(owner.key, problemPlace(row.id), problem) as Problem,
  })));
}

const inQueue = () => operations.orderBy("order").toArray();
const rowsOf = async (entityId: string) => (await operations.where("entityId").equals(entityId).toArray()).sort((one, other) => one.order! - other.order!);
const stateOf = (rows: readonly Pick<OperationRow, "id" | "status" | "isSent">[]) => rows.map(({ id, status, isSent }) => `${id} ${status} ${isSent}`).join();

const updateRows = (isMeant: (row: OperationRow) => boolean, change: (row: OperationRow) => Partial<OperationRow>) =>
  writeForSure(() => database.transaction("rw", operations, async () => { await operations.bulkPut((await inQueue()).filter(isMeant).map((row) => ({ ...row, ...change(row) }))); }));

/**
 * Changes what waits for one entry. `plan` gets what is there now, and is asked
 * again when another tab sends or changes some of it in the meantime. The
 * result says whether anything was replaced; null when this device does not
 * keep it.
 */
export const writeOperation = (accountId: string, entityId: string, plan: (chain: readonly Queued[]) => Plan) => inOrder(async (): Promise<{ replaced: boolean; id: string | null } | null> => {
  for (;;) {
    const owner = await ownerFor(accountId);
    if (owner === undefined) return null;
    const rows = await rowsOf(entityId);
    const { remove, add } = plan(await read(owner, rows));
    let row: OperationRow | null = null;
    if (add !== null) {
      const { operation, seen, order } = add;
      row = {
        ...(order === undefined ? {} : { order }),
        id: operation.id, entity: operation.entity, entityId, status: "waiting", isSent: false, attempts: 0, retryAt: 0, createdAt: Date.now(), problem: null,
        ...await seal(owner.key, place(operation.id), { operation, seen }),
      };
    }
    const isWritten = await writeForSure(() => database.transaction("rw", database.owner, operations, async () => {
      if (!await isStillOf(owner) || stateOf(await rowsOf(entityId)) !== stateOf(rows)) return false;
      await operations.bulkDelete(remove);
      if (row !== null) await operations.add(row);
      return true;
    }));
    if (isWritten) return { replaced: remove.length > 0, id: row?.id ?? null };
  }
}, null);

export const findOperation = (id: string) => inOrder(async () => {
  const [owner, row] = await Promise.all([getOwner(), operations.get({ id })]);
  return owner && row ? (await read(owner, [row]))[0] : undefined;
}, undefined);

/**
 * The next ones to send. From here on the server may have them. One that the
 * user has to choose about is asked again too: another device may have done so.
 */
export const takeOperations = ({ most, except, everything }: { most: number; except: ReadonlySet<string>; everything: boolean }) => inOrder(async () => {
  const owner = await getOwner();
  if (owner === undefined) return [];
  const taken = await writeForSure(() => database.transaction("rw", operations, async () => {
    const now = Date.now();
    const rows = (await inQueue()).filter(({ id, status, retryAt }) => status !== "failed" && (everything || retryAt <= now) && !except.has(id)).slice(0, most);
    await operations.bulkPut(rows.filter(({ status }) => status === "waiting").map((row) => ({ ...row, isSent: true })));
    return rows;
  }));
  return (await read(owner, taken)).map(({ operation }) => operation);
}, []);

/** What the server said about each of them. */
export const settleOperations = (results: readonly SyncOperationResult[]) => inOrder(async () => {
  const owner = await getOwner();
  if (owner === undefined) return;
  const problems = new Map(await Promise.all(results.map(async (result) =>
    [result.id, await seal(owner.key, problemPlace(result.id), result.status === "failed" ? { code: result.code, message: result.message, issues: result.issues } : UNKNOWN_BASE)] as const)));
  await writeForSure(() => database.transaction("rw", operations, async () => {
    for (const result of results) {
      const row = await operations.get({ id: result.id });
      if (row === undefined) continue;
      if (result.status === "completed") await operations.delete(row.order!);
      else if (result.status === "conflict") await operations.put({ ...row, status: "conflict", isSent: true });
      // Nothing changes until the one it builds on does.
      else if (result.status === "waiting") await operations.put({ ...row, isSent: false, ...(await operations.get({ id: result.waitingFor }) ? { retryAt: Date.now() + FIRST_WAIT_MS } : { status: "failed", problem: problems.get(result.id) ?? null }) });
      else await operations.put({ ...row, isSent: false, problem: problems.get(result.id) ?? null, ...later(row, result.retry) });
    }
  }));
}, undefined);

function later({ attempts }: OperationRow, canRetry: boolean, waitMs = 0): Pick<OperationRow, "status" | "attempts" | "retryAt"> {
  const next = attempts + 1;
  return { attempts: next, status: canRetry && next < MOST_ATTEMPTS ? "waiting" : "failed", retryAt: Date.now() + Math.max(waitAfter(next), waitMs) };
}

/** The server answered, but could not handle any of them now. */
export const postponeOperations = (ids: readonly string[], problem: Problem, waitMs?: number) => inOrder(async () => {
  const owner = await getOwner();
  if (owner === undefined) return;
  const sealed = new Map(await Promise.all(ids.map(async (id) => [id, await seal(owner.key, problemPlace(id), problem)] as const)));
  await updateRows(({ id, status }) => status === "waiting" && sealed.has(id), (row) => ({ ...later(row, true, waitMs), problem: sealed.get(row.id) ?? null }));
}, undefined);

/** The user wants to try again what failed, of one entry or of all. */
export const retryOperations = (entityId?: string) => inOrder(() =>
  updateRows((row) => row.status === "failed" && (entityId === undefined || row.entityId === entityId), () => ({ status: "waiting", attempts: 0, retryAt: 0 })), undefined);

/** Whether the server may not know about everything that was done to it. */
export const isInQueue = (entityId: string) => inOrder(async () => await operations.where("entityId").equals(entityId).count() > 0, false);

/** Of how many entries this device has something that the server does not know. */
export const countUnsent = () => inOrder(async () => new Set((await operations.toArray()).filter(({ status }) => status !== "conflict").map(({ entityId }) => entityId)).size, 0);

export const readQueue = () => inOrder(async () => {
  const owner = await getOwner();
  return owner === undefined ? [] : read(owner, await inQueue());
}, []);

/** Follows the queue, also when another tab or the service worker sends it. Without storage it is empty. */
export function watchQueue(onChange: (queue: Queued[]) => void) {
  let latest = 0;
  const subscription = liveQuery(async () => [await getOwner(), await inQueue()]).subscribe({
    next: () => {
      const turn = ++latest;
      // Decrypting takes a moment, in which the next change can come.
      void readQueue().then((queue) => { if (turn === latest) onChange(queue); });
    },
    error: () => onChange([]),
  });
  return () => { latest = -1; subscription.unsubscribe(); };
}
