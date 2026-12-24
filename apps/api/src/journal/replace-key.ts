import { randomUUID } from "node:crypto";

import type { JournalKey } from "@iuno/config";
import { countAssistantKeys, countJournalKeys, countReviewKeys, countSyncKeys, encryptAssistantAgain, encryptJournalAgain, encryptReviewsAgain, encryptSyncAgain, type IunoDatabase } from "@iuno/db";

import { AssistantCipher } from "../assistant/cipher.js";
import { ReviewCipher } from "../reviews/cipher.js";
import { SyncCipher } from "../sync/cipher.js";
import { MissingKeyError } from "../text-cipher.js";
import { JournalCipher } from "./cipher.js";

const TEXTS_PER_STEP = 100;

/**
 * Encrypts everything that still uses an older key with the newest one: journal
 * entries, lessons from reviews, messages to the assistant, and what devices sent
 * about the journal. Gives how many there were. Nothing is changed when a key that
 * is needed is missing. It can be stopped and started again at any time.
 */
export async function replaceJournalKey(db: IunoDatabase, keys: readonly JournalKey[]): Promise<number> {
  const [journal, review, assistant, sync] = [new JournalCipher(keys), new ReviewCipher(keys), new AssistantCipher(keys), new SyncCipher(keys)];
  const missing = [...await countJournalKeys(db), ...await countReviewKeys(db), ...await countAssistantKeys(db), ...await countSyncKeys(db)].find(({ keyVersion }) => !journal.has(keyVersion));
  if (missing !== undefined) throw new MissingKeyError(missing.keyVersion);
  const step = { keyVersion: journal.keyVersion, limit: TEXTS_PER_STEP, traceId: `journal-key:${randomUUID()}` };

  let total = 0;
  for (const encryptSome of [
    () => encryptJournalAgain(db, step, (entry) => journal.seal(entry, journal.open(entry))),
    () => encryptReviewsAgain(db, step, (lesson) => review.seal(lesson, review.open(lesson))),
    () => encryptAssistantAgain(db, step, (message) => assistant.sealAgain(message)),
    () => encryptSyncAgain(db, step, (operation) => sync.seal(operation, sync.open(operation))),
  ]) {
    for (let changed = await encryptSome(); changed > 0; changed = await encryptSome()) total += changed;
  }
  return total;
}
