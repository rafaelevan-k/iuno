import type { SyncOperationRow, SyncPayload } from "@iuno/db";

import { TextCipher } from "../text-cipher.js";

type OperationIdentity = Pick<SyncOperationRow, "userId" | "clientOperationId">;

const placeOf = ({ userId, clientOperationId }: OperationIdentity) => `sync_operations.payload:${userId}:${clientOperationId}`;

/** Encrypts what a device sent about the journal, with the keys of the journal. */
export class SyncCipher extends TextCipher {
  seal(operation: OperationIdentity, content: unknown): SyncPayload {
    return { payload: { sealed: this.sealText(placeOf(operation), JSON.stringify(content)) }, keyVersion: this.keyVersion };
  }

  open(operation: OperationIdentity & SyncPayload): unknown {
    if (operation.keyVersion === null) return operation.payload;
    return JSON.parse(this.openText(placeOf(operation), String(operation.payload?.sealed), operation.keyVersion));
  }
}
