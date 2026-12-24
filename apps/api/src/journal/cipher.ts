import type { JournalEntryRow, JournalTexts } from "@iuno/db";

import { TextCipher } from "../text-cipher.js";

/** The readable form of what an entry keeps encrypted. */
export type OpenTexts = { thesis: string; expectation: string | null; emotion: string | null };
/** Whose text it is; an encrypted text cannot be opened as part of another entry. */
type EntryIdentity = Pick<JournalEntryRow, "id" | "userId">;

const placeOf = ({ id, userId }: EntryIdentity, field: keyof OpenTexts) => `journal_entries.${field}:${userId}:${id}`;

/** Encrypts with the newest key and decrypts with any of them, so a key can be replaced while entries still use the old one. */
export class JournalCipher extends TextCipher {
  seal(entry: EntryIdentity, { thesis, expectation, emotion }: OpenTexts): JournalTexts {
    const seal = (field: keyof OpenTexts, text: string) => this.sealText(placeOf(entry, field), text);
    return {
      thesis: seal("thesis", thesis),
      expectation: expectation === null ? null : seal("expectation", expectation),
      emotion: emotion === null ? null : seal("emotion", emotion),
      keyVersion: this.keyVersion,
    };
  }

  /** Only the feeling, for what has no business with the rest. */
  openEmotion({ keyVersion, emotion, ...entry }: EntryIdentity & Pick<JournalTexts, "emotion" | "keyVersion">): string | null {
    return emotion === null ? null : this.openText(placeOf(entry, "emotion"), emotion, keyVersion);
  }

  /** Only the thesis, for looking back at it. */
  openThesis({ keyVersion, thesis, ...entry }: EntryIdentity & Pick<JournalTexts, "thesis" | "keyVersion">): string {
    return this.openText(placeOf(entry, "thesis"), thesis, keyVersion);
  }

  /** Throws when a text was changed, or moved here from another entry or field. */
  open({ keyVersion, thesis, expectation, emotion, ...entry }: EntryIdentity & JournalTexts): OpenTexts {
    const open = (field: keyof OpenTexts, sealed: string) => this.openText(placeOf(entry, field), sealed, keyVersion);
    return {
      thesis: open("thesis", thesis),
      expectation: expectation === null ? null : open("expectation", expectation),
      emotion: emotion === null ? null : open("emotion", emotion),
    };
  }
}
