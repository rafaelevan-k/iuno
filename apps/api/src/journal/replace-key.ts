import { randomUUID } from "node:crypto";

import { countJournalKeys, encryptJournalAgain, type IunoDatabase } from "@iuno/db";

import { MissingJournalKeyError, type JournalCipher } from "./cipher.js";

const ENTRIES_PER_STEP = 100;

/**
 * Encrypts every entry that still uses an older key with the newest one, and
 * gives their number. Nothing is changed when a key that is needed is missing.
 * It can be stopped and started again at any time.
 */
export async function replaceJournalKey(db: IunoDatabase, cipher: JournalCipher): Promise<number> {
  const missing = (await countJournalKeys(db)).find(({ keyVersion }) => !cipher.has(keyVersion));
  if (missing !== undefined) throw new MissingJournalKeyError(missing.keyVersion);
  const traceId = `journal-key:${randomUUID()}`;
  let total = 0;
  for (;;) {
    const changed = await encryptJournalAgain(db, { keyVersion: cipher.keyVersion, limit: ENTRIES_PER_STEP, traceId }, (entry) => cipher.seal(entry, cipher.open(entry)));
    if (changed === 0) return total;
    total += changed;
  }
}
