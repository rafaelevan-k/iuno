import { TextCipher } from "../text-cipher.js";

/** Where a piece of a file belongs. It cannot be opened in another export, or in another order. */
export type ExportPart = { userId: string; exportId: string; number: number };

const placeOf = ({ userId, exportId, number }: ExportPart) => `data_export_parts.content:${userId}:${exportId}:${number}`;

/** Encrypts the file of an export with the keys of the journal, which it holds in the clear. */
export class ExportCipher extends TextCipher {
  seal(part: ExportPart, bytes: Uint8Array): Buffer {
    return this.sealBytes(placeOf(part), bytes);
  }

  open(part: ExportPart, sealed: Uint8Array, keyVersion: number): Buffer {
    return this.openBytes(placeOf(part), sealed, keyVersion);
  }
}
