import Dexie, { type Table } from "dexie";
import type { SyncEntity } from "@iuno/contracts";
import type { Sealed } from "./sealed";

/** Whose data this is, and the key that opens it. There is never more than one. */
export type OwnerRow = { id: "owner"; accountId: string; keyId: string; key: CryptoKey };
/** What a query last answered. `shape` says which contracts it follows. */
export type SnapshotRow = Sealed & { query: string; savedAt: number; shape: string };
/** Text that is not saved yet, of a journal entry or of a new one. */
export type DraftRow = Sealed & { entry: string };
/**
 * A change that the server has not confirmed. `isSent`: it may have it, only
 * nobody said so. `failed`: it waits for the user. `conflict`: the server has
 * it, and the user has to choose between two versions.
 */
export type OperationRow = Sealed & {
  /** In the order in which they were made. Given by the database. */
  order?: number;
  id: string;
  entity: SyncEntity;
  entityId: string;
  status: "waiting" | "failed" | "conflict";
  isSent: boolean;
  /** How often the server could not handle it, and from when it may be sent again. */
  attempts: number;
  retryAt: number;
  createdAt: number;
  /** Why it failed. */
  problem: Sealed | null;
};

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
  declare operations: Table<OperationRow, number>;

  constructor(name = "iuno") {
    super(name);
    this.version(1).stores({ owner: "id", snapshots: "query, savedAt" });
    this.version(2).stores({ drafts: "entry" });
    this.version(3).stores({ operations: "++order, &id, entityId" });
  }
}
