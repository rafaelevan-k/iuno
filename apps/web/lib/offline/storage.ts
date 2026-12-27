import type { Answer, Sending } from "./send";

/**
 * What pages use of `store.ts`, `queue.ts` and `send.ts`. Those bring a library
 * for IndexedDB that no page needs to show itself, so they are loaded later.
 * Nothing fails here either: without them it is as if this device keeps
 * nothing.
 */
const store = () => import("./store");
const queue = () => import("./queue");
const send = () => import("./send");

/** For the first page to load its data and show it. */
const PAGE_FIRST_MS = 1_500;
/** Starts now, for what the user or the page waits for. */
export let openStorage = () => {};
/** What can wait until the first page is there. */
export const isPageOpen = typeof document === "undefined" || document.readyState === "complete" ? Promise.resolve() : new Promise<void>((resolve) => {
  openStorage = resolve;
  setTimeout(resolve, PAGE_FIRST_MS);
});

/**
 * Everything goes through here and starts in the order in which it was asked
 * for, whichever file arrives first: a change can only be kept once it is
 * known whose device this is.
 */
let lastStart: Promise<unknown> = Promise.resolve();
const whenOpen = <Args extends unknown[], Result>(find: () => Promise<(...args: Args) => Promise<Result>>, otherwise: Result) =>
  (...args: Args): Promise<Result> => {
    const found = isPageOpen.then(find);
    const start = Promise.allSettled([found, lastStart]).then(() => found);
    const result = start.then((work) => work(...args), () => otherwise);
    lastStart = start;
    return result;
  };
const now = <Args extends unknown[], Result>(find: () => Promise<(...args: Args) => Promise<Result>>, otherwise: Result) => {
  const work = whenOpen(find, otherwise);
  return (...args: Args) => { openStorage(); return work(...args); };
};

/** `instead` is called when there is nothing to watch. */
function watchLater<Args extends unknown[]>(find: () => Promise<(...args: Args) => () => void>, instead: (...args: Args) => void = () => {}) {
  return (...args: Args) => {
    let stop = () => {};
    let isStopped = false;
    isPageOpen.then(find).then((watch) => { if (!isStopped) stop = watch(...args); }, () => { if (!isStopped) instead(...args); });
    return () => { isStopped = true; stop(); };
  };
}

export const claim = whenOpen(async () => (await store()).claim, undefined);
export const keepSnapshot = whenOpen(async () => (await store()).keepSnapshot, undefined);
export const readSnapshot = now(async () => (await store()).readSnapshot, null);
export const forgetSnapshots = now(async () => (await store()).forgetSnapshots, undefined);
/** Has to happen, also without the library. */
export const forgetEverything = () => isPageOpen.then(store).then((loaded) => loaded.forgetEverything(), () => { indexedDB.deleteDatabase("iuno"); }).catch(() => undefined);
export const onNoRoom = watchLater(async () => (await import("./device")).onNoRoom);

export const readDraftOf = now(async () => (await store()).readDraftOf, null);
export const keepDraftOf = now(async () => (await store()).keepDraftOf, false);
export const removeDraftOf = now(async () => (await store()).removeDraftOf, undefined);
export const watchDraft = watchLater(async () => (await store()).watchDraft);

export const writeOperation = now(async () => (await queue()).writeOperation, null);
export const findOperation = now(async () => (await queue()).findOperation, undefined);
export const isInQueue = now(async () => (await queue()).isInQueue, false);
export const countUnsent = now(async () => (await queue()).countUnsent, 0);
export const retryOperations = now(async () => (await queue()).retryOperations, undefined);
export const readQueue = now(async () => (await queue()).readQueue, []);
export const watchQueue = watchLater(async () => (await queue()).watchQueue, (onChange) => onChange([]));

const UNREACHABLE = { kind: "unreachable", isTimeout: false } as const satisfies Answer;
export const postBatch = now(async () => (await send()).postBatch, UNREACHABLE as Answer);
export const sendQueue = now(async () => (await send()).sendQueue, { end: UNREACHABLE.kind, results: [] } as Sending);
