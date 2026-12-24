import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import type { JournalKey } from "@iuno/config";
import type { JournalEntryRow, JournalTexts } from "@iuno/db";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** Texts are filled up to a multiple of this; otherwise the length of an emotion would tell which one it is. */
const BLOCK_BYTES = 32;
const END_OF_TEXT = 0x80;

/** The readable form of what an entry keeps encrypted. */
export type OpenTexts = { thesis: string; expectation: string | null; emotion: string | null };
/** Whose text it is; an encrypted text cannot be opened as part of another entry. */
type EntryIdentity = Pick<JournalEntryRow, "id" | "userId">;

/** The key that an entry needs is not among the configured ones. */
export class MissingJournalKeyError extends Error {
  constructor(readonly keyVersion: number) {
    super(`Version ${keyVersion} of the journal key is not configured`);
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

/** Encrypts with the newest key and decrypts with any of them, so a key can be replaced while entries still use the old one. */
export class JournalCipher {
  readonly keyVersion: number;
  private readonly keys: ReadonlyMap<number, Buffer>;

  constructor(keys: readonly JournalKey[]) {
    if (keys.length === 0) throw new Error("The journal needs a key");
    this.keys = new Map(keys.map(({ version, key }) => [version, Buffer.from(key, "base64url")]));
    this.keyVersion = Math.max(...this.keys.keys());
  }

  has(version: number): boolean {
    return this.keys.has(version);
  }

  seal(entry: EntryIdentity, { thesis, expectation, emotion }: OpenTexts): JournalTexts {
    const seal = (field: keyof OpenTexts, text: string) => {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(ALGORITHM, this.keyOf(this.keyVersion), iv, { authTagLength: TAG_BYTES }).setAAD(contextOf(entry, field));
      const encrypted = Buffer.concat([cipher.update(pad(text)), cipher.final(), cipher.getAuthTag()]);
      return `${iv.toString("base64url")}.${encrypted.toString("base64url")}`;
    };
    return {
      thesis: seal("thesis", thesis),
      expectation: expectation === null ? null : seal("expectation", expectation),
      emotion: emotion === null ? null : seal("emotion", emotion),
      keyVersion: this.keyVersion,
    };
  }

  /** Throws when a text was changed, or moved here from another entry or field. */
  open({ keyVersion, thesis, expectation, emotion, ...entry }: EntryIdentity & JournalTexts): OpenTexts {
    const open = (field: keyof OpenTexts, sealed: string) => {
      const [iv = "", encrypted = ""] = sealed.split(".");
      const bytes = Buffer.from(encrypted, "base64url");
      const decipher = createDecipheriv(ALGORITHM, this.keyOf(keyVersion), Buffer.from(iv, "base64url"), { authTagLength: TAG_BYTES })
        .setAAD(contextOf(entry, field))
        .setAuthTag(bytes.subarray(-TAG_BYTES));
      return unpad(Buffer.concat([decipher.update(bytes.subarray(0, -TAG_BYTES)), decipher.final()]));
    };
    return {
      thesis: open("thesis", thesis),
      expectation: expectation === null ? null : open("expectation", expectation),
      emotion: emotion === null ? null : open("emotion", emotion),
    };
  }

  private keyOf(version: number): Buffer {
    const key = this.keys.get(version);
    if (key === undefined) throw new MissingJournalKeyError(version);
    return key;
  }
}

const contextOf = ({ id, userId }: EntryIdentity, field: keyof OpenTexts) => Buffer.from(`journal_entries.${field}:${userId}:${id}`, "utf8");
