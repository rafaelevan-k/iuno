import { liveQuery } from "dexie";
import type { OwnerRow } from "./database";
import { database, getOwner, hasRoomForCopies, inOrder, isFull, isStillOf, makeRoom, ownerFor, writeForSure } from "./device";
import { createKey, seal, unseal } from "./sealed";

/**
 * Copies and drafts on this device; `queue.ts` has the changes. Nothing here
 * ever fails: a browser can refuse its storage, for example in a private
 * window, and Iuno then simply works without it.
 */

/** Changes with the contracts. What was stored in another shape could break a page. */
const SHAPE = process.env.CONTRACTS_SHAPE ?? "development";
/** Everything that is always kept, and the last few recommendations that were opened. */
const MOST_SNAPSHOTS = 40;

/** What arrived before it was clear whose it is. */
const waiting = new Map<string, { data: unknown; savedAt: number }>();
let claimed = false;

async function putSnapshot(query: string, { data, savedAt }: { data: unknown; savedAt: number }) {
  const owner = await getOwner();
  if (owner === undefined || !hasRoomForCopies()) return;
  const sealed = await seal(owner.key, `snapshots:${query}`, data);
  try {
    await database.transaction("rw", database.owner, database.snapshots, async () => {
      if (!await isStillOf(owner)) return;
      await database.snapshots.put({ query, savedAt, shape: SHAPE, ...sealed });
      const extra = await database.snapshots.count() - MOST_SNAPSHOTS;
      if (extra > 0) await database.snapshots.bulkDelete(await database.snapshots.orderBy("savedAt").limit(extra).primaryKeys());
    });
  } catch (error) {
    if (isFull(error)) await makeRoom();
  }
}

/** Says who is signed in. What someone else left on this device is removed first. */
export const claim = (accountId: string) => inOrder(async () => {
  if ((await getOwner())?.accountId !== accountId) {
    const owner: OwnerRow = { id: "owner", accountId, keyId: crypto.randomUUID(), key: await createKey() };
    await database.transaction("rw", database.tables, async () => {
      await Promise.all(database.tables.map((table) => table.clear()));
      await database.owner.add(owner);
    });
  }
  claimed = true;
  for (const [query, snapshot] of waiting) await putSnapshot(query, snapshot);
  waiting.clear();
}, undefined);

export function keepSnapshot(query: string, data: unknown): Promise<void> {
  const snapshot = { data, savedAt: Date.now() };
  if (claimed) return inOrder(() => putSnapshot(query, snapshot), undefined);
  waiting.set(query, snapshot);
  return Promise.resolve();
}

/** Without asking who is signed in: that is not known without a connection. */
export const readSnapshot = (query: string) => inOrder(async () => {
  const [owner, row] = await Promise.all([getOwner(), database.snapshots.get(query)]);
  if (owner === undefined || row?.shape !== SHAPE) return null;
  return { data: await unseal(owner.key, `snapshots:${query}`, row), savedAt: row.savedAt };
}, null);

/** The session is over, possibly because another device ended it. What the server does not have yet stays for when the same user is back. */
export function forgetSnapshots() {
  claimed = false;
  waiting.clear();
  return inOrder(() => database.snapshots.clear(), undefined);
}

/** Nothing of this account stays on the device. */
export function forgetEverything() {
  claimed = false;
  waiting.clear();
  return inOrder(() => database.delete({ disableAutoOpen: false }), undefined);
}

export const readDraftOf = (accountId: string, entry: string) => inOrder(async () => {
  const [owner, row] = await Promise.all([ownerFor(accountId), database.drafts.get(entry)]);
  return owner && row ? await unseal(owner.key, `drafts:${entry}`, row) : null;
}, null);

/** False when this device does not keep it. */
export const keepDraftOf = (accountId: string, entry: string, draft: unknown) => inOrder(async () => {
  const owner = await ownerFor(accountId);
  if (owner === undefined) return false;
  const sealed = await seal(owner.key, `drafts:${entry}`, draft);
  return writeForSure(() => database.transaction("rw", database.owner, database.drafts, async () => {
    if (!await isStillOf(owner)) return false;
    await database.drafts.put({ entry, ...sealed });
    return true;
  }));
}, false);

export const removeDraftOf = (entry: string) => inOrder(() => database.drafts.delete(entry), undefined);

/** Follows whether this draft exists, also when another tab writes or removes it. */
export function watchDraft(accountId: string, entry: string, onChange: (exists: boolean) => void) {
  const subscription = liveQuery(async () => await ownerFor(accountId) !== undefined && await database.drafts.get(entry) !== undefined).subscribe(onChange);
  return () => subscription.unsubscribe();
}
