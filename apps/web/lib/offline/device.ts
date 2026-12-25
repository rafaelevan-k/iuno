import { IunoDatabase, type OwnerRow } from "./database";

/**
 * What `store.ts` and `queue.ts` share. Also runs in the service worker, so it
 * knows nothing of the pages.
 */
export const database = new IunoDatabase();

/** One after the other, in the order asked for: what was written last has to be what stays. */
let last: Promise<unknown> = Promise.resolve();
export function inOrder<Result>(work: () => Promise<Result>, otherwise: Result): Promise<Result> {
  const result = last.then(work).catch(() => otherwise);
  last = result;
  return result;
}

export const getOwner = () => database.owner.get("owner");
export const ownerFor = async (accountId: string) => {
  const owner = await getOwner();
  return owner?.accountId === accountId ? owner : undefined;
};
/** Another tab may have signed out while this was being encrypted. */
export const isStillOf = async (owner: OwnerRow) => (await getOwner())?.keyId === owner.keyId;

let hasRoom = true;
let tellNoRoom = () => {};
/** For what can be loaded again. False once the device was full during this visit. */
export const hasRoomForCopies = () => hasRoom;

/** Called when the device is full. The snapshots are gone by then, and there are no new ones during this visit. */
export function onNoRoom(listener: () => void) {
  tellNoRoom = listener;
  return () => { tellNoRoom = () => {}; };
}

/** Dexie wraps what the browser says, and a full disk can also show only when the transaction ends. */
export const isFull = (error: unknown): boolean =>
  error instanceof Error && (error.name === "QuotaExceededError" || isFull((error as { inner?: unknown }).inner));

/** What the server still has makes room for what only exists here. */
export async function makeRoom() {
  hasRoom = false;
  await database.snapshots.clear();
  tellNoRoom();
}

/** For what only exists on this device. Tries once more after making room. */
export async function writeForSure<Result>(write: () => Promise<Result>): Promise<Result> {
  try {
    return await write();
  } catch (error) {
    if (!isFull(error)) throw error;
    await makeRoom();
    return await write();
  }
}
