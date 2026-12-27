import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import type { JournalKey } from "@iuno/config";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** Texts are filled up to a multiple of this; otherwise the length of an emotion would tell which one it is. */
const BLOCK_BYTES = 32;
const END_OF_TEXT = 0x80;

/** The key that a text needs is not among the configured ones. */
export class MissingKeyError extends Error {
  constructor(readonly keyVersion: number) {
    super(`Version ${keyVersion} of the encryption key is not configured`);
  }
}

function pad(text: string): Buffer {
  const bytes = Buffer.from(text, "utf8");
  const padded = Buffer.alloc((Math.floor(bytes.length / BLOCK_BYTES) + 1) * BLOCK_BYTES);
  bytes.copy(padded);
  padded[bytes.length] = END_OF_TEXT;
  return padded;
}

const unpad = (padded: Buffer) => padded.subarray(0, padded.lastIndexOf(END_OF_TEXT)).toString("utf8");

/**
 * Encrypts what a user wrote. `place` says where a text belongs, such as
 * "journal_entries.thesis:<user>:<entry>"; it cannot be opened anywhere else.
 */
export class TextCipher {
  /** The newest one, which new texts are encrypted with. Any other can still be opened. */
  readonly keyVersion: number;
  private readonly keys: ReadonlyMap<number, Buffer>;

  constructor(keys: readonly JournalKey[]) {
    if (keys.length === 0) throw new Error("Encryption needs a key");
    this.keys = new Map(keys.map(({ version, key }) => [version, Buffer.from(key, "base64url")]));
    this.keyVersion = Math.max(...this.keys.keys());
  }

  has(version: number): boolean {
    return this.keys.has(version);
  }

  sealText(place: string, text: string, keyVersion = this.keyVersion): string {
    const sealed = this.sealBytes(place, pad(text), keyVersion);
    return `${sealed.subarray(0, IV_BYTES).toString("base64url")}.${sealed.subarray(IV_BYTES).toString("base64url")}`;
  }

  /** Throws when a text was changed, or moved here from another place. */
  openText(place: string, sealed: string, keyVersion: number): string {
    const [iv = "", encrypted = ""] = sealed.split(".");
    return unpad(this.openBytes(place, Buffer.concat([Buffer.from(iv, "base64url"), Buffer.from(encrypted, "base64url")]), keyVersion));
  }

  /** For what is not a text, such as a piece of a file. Its length can be seen. */
  sealBytes(place: string, bytes: Uint8Array, keyVersion = this.keyVersion): Buffer {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.keyOf(keyVersion), iv, { authTagLength: TAG_BYTES }).setAAD(Buffer.from(place, "utf8"));
    return Buffer.concat([iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
  }

  /** Throws like `openText`. */
  openBytes(place: string, sealed: Uint8Array, keyVersion: number): Buffer {
    const decipher = createDecipheriv(ALGORITHM, this.keyOf(keyVersion), sealed.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES })
      .setAAD(Buffer.from(place, "utf8"))
      .setAuthTag(sealed.subarray(-TAG_BYTES));
    return Buffer.concat([decipher.update(sealed.subarray(IV_BYTES, -TAG_BYTES)), decipher.final()]);
  }

  private keyOf(version: number): Buffer {
    const key = this.keys.get(version);
    if (key === undefined) throw new MissingKeyError(version);
    return key;
  }
}
