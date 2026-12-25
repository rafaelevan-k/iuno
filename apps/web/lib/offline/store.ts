import { liveQuery } from "dexie";
import { IunoDatabase, type OwnerRow } from "./database";
import { createKey, seal, unseal } from "./sealed";

/**
 * The only way to the database on this device. Nothing here ever fails: a
 * browser can refuse its storage, for example in a private window, and Iuno
 * then simply works without it.
 */
const database = new IunoDatabase();

/** Changes with the contracts. What was stored in another shape could break a page. */
const SHAPE = process.env.CONTRACTS_SHAPE ?? "development";
/** Everything that is always kept, and the last few recommendations that were opened. */
const MOST_SNAPSHOTS = 40;

/** One after the other, in the order asked for: the draft that was written last has to be the one that stays. */
let last: Promise<unknown> = Promise.resolve();
function inOrder<Result>(work: () => Promise<Result>, otherwise: Result): Promise<Result> {
  const result = last.then(work).catch(() => otherwise);
  last = result;
  return result;
}

const getOwner = () => database.owner.get("owner");

/** Another tab may have signed out while this was being encrypted. */
const isStillOf = async (owner: OwnerRow) => (await getOwner())?.keyId === owner.keyId;

/** What arrived before it was clear whose it is. */
const waiting = new Map<string, { data: unknown; savedAt: number }>();
let claimed = false;
let hasRoom = true;
let tellNoRoom = () => {};

/** Called when the device is full. The snapshots are gone by then, and there are no new ones during this visit. */
export function onNoRoom(listener: () => void) {
  tellNoRoom = listener;
  return () => { tellNoRoom = () => {}; };
}

/** Dexie wraps what the browser says, and a full disk can also show only when the transaction ends. */
const isFull = (error: unknown): boolean =>
  error instanceof Error && (error.name === "QuotaExceededError" || isFull((error as { inner?: unknown }).inner));

/** What the server still has makes room for what only exists here. */
async function makeRoom() {
  hasRoom = false;
  waiting.clear();
  await database.snapshots.clear();
  tellNoRoom();
}

async function putSnapshot(query: string, { data, savedAt }: { data: unknown; savedAt: number }) {
  const owner = await getOwner();
  if (owner === undefined || !hasRoom) return;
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

/** The session is over, possibly because another device ended it. What was not saved yet stays for when the same user is back. */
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

const ownerFor = async (accountId: string) => {
  const owner = await getOwner();
  return owner?.accountId === accountId ? owner : undefined;
};

export const readDraftOf = (accountId: string, entry: string) => inOrder(async () => {
  const [owner, row] = await Promise.all([ownerFor(accountId), database.drafts.get(entry)]);
  return owner && row ? await unseal(owner.key, `drafts:${entry}`, row) : null;
}, null);

/** False when this device does not keep it. */
export const keepDraftOf = (accountId: string, entry: string, draft: unknown) => inOrder(async () => {
  const owner = await ownerFor(accountId);
  if (owner === undefined) return false;
  const sealed = await seal(owner.key, `drafts:${entry}`, draft);
  const put = () => database.transaction("rw", database.owner, database.drafts, async () => {
    if (!await isStillOf(owner)) return false;
    await database.drafts.put({ entry, ...sealed });
    return true;
  });
  try {
    return await put();
  } catch (error) {
    if (!isFull(error)) return false;
    await makeRoom();
    return await put();
  }
}, false);

export const removeDraftOf = (entry: string) => inOrder(() => database.drafts.delete(entry), undefined);

/** Follows whether this draft exists, also when another tab writes or removes it. */
export function watchDraft(accountId: string, entry: string, onChange: (exists: boolean) => void) {
  const subscription = liveQuery(async () => await ownerFor(accountId) !== undefined && await database.drafts.get(entry) !== undefined).subscribe(onChange);
  return () => subscription.unsubscribe();
}
