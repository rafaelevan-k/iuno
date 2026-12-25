import type { CreatePortfolioTransaction, JournalEntry, PortfolioTransaction, SyncOperationInput, WriteJournalEntry } from "@iuno/contracts";
import type { OperationRow } from "./database";
import { fieldsOfEntry, fieldsOfTransaction } from "./fields";

/**
 * What the user wants to be there. `data` is all of it, or null to delete it,
 * and `seen` is what the server had on screen, or null for something new.
 * `after` is the change that was on screen instead, when one was still waiting:
 * it can be sent before this one is made.
 */
export type Change = { id: string; entityId: string } & (
  | { entity: "transaction"; seen: PortfolioTransaction | null; data: CreatePortfolioTransaction | null; after?: Earlier<CreatePortfolioTransaction> | undefined }
  | { entity: "journal_entry"; seen: JournalEntry | null; data: WriteJournalEntry | null; after?: Earlier<WriteJournalEntry> | undefined }
);
type Earlier<Data> = { id: string; data: Data | null };
export type Problem = { code: string; message: string; issues: { path: (string | number)[]; code: string; message: string }[] };
/** An operation in the queue, readable. `seen` is what the server had before the first of them. */
export type Queued = Omit<OperationRow, "iv" | "content" | "problem"> & { order: number; operation: SyncOperationInput; seen: Change["seen"]; problem: Problem | null };

/** The server does not have it: it was never sent, or the last answer was that nothing changed. */
export const isOpen = ({ isSent, status }: Pick<Queued, "isSent" | "status">) => !isSent && status !== "conflict";

const dataOf = (operation: SyncOperationInput) => operation.operation === "delete" ? null : operation.data;
const fieldsOf = (change: Change) => change.seen === null ? null : change.entity === "transaction" ? fieldsOfTransaction(change.seen) : fieldsOfEntry(change.seen);

type Base = { version: number; data?: unknown } | { operationId: string; data?: unknown };

/** One change as the server takes it. Without a `base` it is something new. */
export function operationOf({ id, entity, entityId, data }: Change, base: Base | null): SyncOperationInput {
  const head = { id, entity, entityId };
  if (base === null) return { ...head, operation: "create", data } as SyncOperationInput;
  if (data !== null) return { ...head, operation: "update", base, data } as SyncOperationInput;
  return { ...head, operation: "delete", base: "version" in base ? { version: base.version } : { operationId: base.operationId } } as SyncOperationInput;
}

function baseOf(change: Change): Base | null {
  if (change.after) return { operationId: change.after.id, data: change.after.data };
  return change.seen === null ? null : { version: change.seen.version, data: fieldsOf(change) };
}
/** For when this device cannot keep it. */
export const directOperationOf = (change: Change) => operationOf(change, baseOf(change));

export type Plan = { remove: number[]; add: Pick<Queued, "operation" | "seen"> & { order?: number } | null };

/** Everything that the server does not have, from the first of them on: the later ones build on it. */
const openPart = (chain: readonly Queued[]) => {
  const first = chain.findIndex(isOpen);
  return first === -1 ? [] : chain.slice(first);
};

/**
 * How a change joins the ones that wait for the same entry. What the server
 * does not have is replaced, so a mistake that was corrected before it was sent
 * leaves no trace. What it may have stays, and the change builds on it.
 */
export function planChange(chain: readonly Queued[], change: Change): Plan {
  const open = openPart(chain);
  const last = chain[chain.length - open.length - 1];
  const [first] = open;
  const seen = chain[0]?.seen ?? change.seen;
  const remove = open.map(({ order }) => order);
  // It never got there, so there is nothing to delete.
  if (last === undefined && first?.operation.operation === "create" && change.data === null) return { remove, add: null };

  let base = baseOf(change);
  if (last !== undefined) base = { operationId: last.id, data: dataOf(last.operation) };
  else if (first !== undefined) base = first.operation.operation === "create" ? null : { ...first.operation.base, data: seen === null ? null : fieldsOf({ ...change, seen } as Change) };
  return { remove, add: { operation: operationOf(change, base), seen, ...(first ? { order: first.order } : {}) } };
}

/** Forgets what the server does not have. */
export const planDiscard = (chain: readonly Queued[]): Plan => ({ remove: openPart(chain).map(({ order }) => order), add: null });

export type Pending = {
  entityId: string;
  /** The last operation, for telling whether something happened to it. */
  id: string;
  /** `failed` needs the user, and `conflict` a choice. */
  status: Queued["status"];
  kind: "create" | "update" | "delete";
  problem: Problem | null;
  createdAt: number;
  /** When the next part of it is due. */
  retryAt: number;
  /** The server does not have any of it, so it can be thrown away. */
  canDiscard: boolean;
} & (
  | { entity: "transaction"; seen: PortfolioTransaction | null; data: CreatePortfolioTransaction | null }
  | { entity: "journal_entry"; seen: JournalEntry | null; data: WriteJournalEntry | null }
);

/** What waits, one per entry, in the order in which it was first changed. */
export function pendingOf(queue: readonly Queued[]): Pending[] {
  const chains = new Map<string, Queued[]>();
  for (const item of queue) chains.set(item.entityId, [...(chains.get(item.entityId) ?? []), item]);
  return [...chains.values()].map((chain) => {
    const [first, last] = [chain[0]!, chain[chain.length - 1]!];
    const stuck = chain.find(({ status }) => status === "conflict") ?? chain.find(({ status }) => status === "failed");
    const data = dataOf(last.operation);
    return {
      entity: first.entity,
      entityId: first.entityId,
      id: last.id,
      status: stuck?.status ?? "waiting",
      kind: data === null ? "delete" : first.operation.operation === "create" ? "create" : "update",
      problem: stuck?.problem ?? null,
      createdAt: first.createdAt,
      retryAt: Math.min(...chain.filter(({ status }) => status === "waiting").map(({ retryAt }) => retryAt)),
      canDiscard: isOpen(first),
      seen: first.seen,
      // A deleted entry still has to be named.
      data: data ?? [...chain].reverse().map(({ operation }) => dataOf(operation)).find((earlier) => earlier !== null) ?? null,
    } as Pending;
  });
}
