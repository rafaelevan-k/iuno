import Dexie, { type Table } from "dexie";
import type { Sealed } from "./sealed";

/** Whose data this is, and the key that opens it. There is never more than one. */
export type OwnerRow = { id: "owner"; accountId: string; keyId: string; key: CryptoKey };
/** What a query last answered. `shape` says which contracts it follows. */
export type SnapshotRow = Sealed & { query: string; savedAt: number; shape: string };
/** Text that is not saved yet, of a journal entry or of a new one. */
export type DraftRow = Sealed & { entry: string };

/**
 * What Iuno keeps in IndexedDB. See docs/offline.md.
 *
 * Versions are only ever added. A device can still have any of the earlier
 * ones, so a version that was released is never changed: a new one lists the
 * tables that differ, with an `upgrade` when the rows have to change too. An
 * upgrade cannot open the sealed parts, because the transaction ends while
 * WebCrypto works; put a new shape next to the old one instead.
 */
export class IunoDatabase extends Dexie {
  declare owner: Table<OwnerRow, "owner">;
  declare snapshots: Table<SnapshotRow, string>;
  declare drafts: Table<DraftRow, string>;

  constructor(name = "iuno") {
    super(name);
    this.version(1).stores({ owner: "id", snapshots: "query, savedAt" });
    this.version(2).stores({ drafts: "entry" });
  }
}
