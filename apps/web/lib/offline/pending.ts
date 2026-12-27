import { useSyncExternalStore } from "react";
import { pendingOf, type Pending, type Queued } from "./chain";
import { openStorage, readQueue, watchQueue } from "./storage";

export type { Pending } from "./chain";
export type PendingTransaction = Extract<Pending, { entity: "transaction" }>;
export type PendingEntry = Extract<Pending, { entity: "journal_entry" }>;

const NONE: Pending[] = [];
let queue: Queued[] = [];
let visible: Queued[] = [];
/** Undefined until the device was asked. */
let shown: Pending[] | undefined;
/** Being sent by a form that is on screen and says so itself. */
const hidden = new Set<string>();
const listeners = new Set<() => void>();
const goneListeners = new Set<(operations: Queued[]) => void>();
let stopWatching: (() => void) | null = null;

function publish() {
  const before = visible;
  visible = queue.filter(({ id }) => !hidden.has(id));
  const left = new Set(queue.map(({ id }) => id));
  const gone = before.filter(({ id }) => !left.has(id));
  if (gone.length > 0) for (const listener of goneListeners) listener(gone);
  if (visible.length === 0 && shown?.length === 0) return;
  shown = visible.length === 0 ? NONE : pendingOf(visible);
  for (const listener of listeners) listener();
}

/** Calls `listener` whenever the answer of `getPending` changes. */
export function watchPending(listener: () => void) {
  listeners.add(listener);
  stopWatching ??= watchQueue((next) => { queue = next; publish(); });
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    stopWatching?.();
    stopWatching = null;
    queue = [];
    visible = [];
    shown = undefined;
  };
}

function watchSoon(listener: () => void) {
  openStorage();
  return watchPending(listener);
}

/** What the server has not confirmed yet, one per entry. Follows other tabs and the service worker while it is watched. */
export const getPending = () => shown ?? NONE;
export const usePending = () => useSyncExternalStore(watchPending, getPending, () => NONE);
/** Whether `usePending` knows, for a page that waits for it. */
export const useIsPendingKnown = () => useSyncExternalStore(watchSoon, () => shown !== undefined, () => false);

/** Needed before sending, too: that something left the queue is only noticed when it was seen in it. */
export async function lookNow() {
  const next = await readQueue();
  if (stopWatching === null) return;
  queue = next;
  publish();
}

/** Tells which operations left the queue, whoever sent them: the server has something new. */
export function watchGone(listener: (operations: Queued[]) => void) {
  goneListeners.add(listener);
  const stop = watchPending(() => undefined);
  return () => { goneListeners.delete(listener); stop(); };
}

export async function whileHidden<Result>(id: string, work: () => Promise<Result>): Promise<Result> {
  hidden.add(id);
  try {
    return await work();
  } finally {
    hidden.delete(id);
    // Not what was there before: it would be on screen for a moment.
    await lookNow();
  }
}
