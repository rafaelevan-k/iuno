import { randomUUID } from "node:crypto";

import type { JournalKey } from "@iuno/config";
import { countAssistantKeys, countJournalKeys, countReviewKeys, encryptAssistantAgain, encryptJournalAgain, encryptReviewsAgain, type IunoDatabase } from "@iuno/db";

import { AssistantCipher } from "../assistant/cipher.js";
import { ReviewCipher } from "../reviews/cipher.js";
import { MissingKeyError } from "../text-cipher.js";
import { JournalCipher } from "./cipher.js";

const TEXTS_PER_STEP = 100;

/**
 * Encrypts every journal entry, every lesson from a review, and every message
 * to the assistant that still uses an older key with the newest one, and gives their number. Nothing is
 * changed when a key that is needed is missing. It can be stopped and started
 * again at any time.
 */
export async function replaceJournalKey(db: IunoDatabase, keys: readonly JournalKey[]): Promise<number> {
  const [journal, review, assistant] = [new JournalCipher(keys), new ReviewCipher(keys), new AssistantCipher(keys)];
  const missing = [...await countJournalKeys(db), ...await countReviewKeys(db), ...await countAssistantKeys(db)].find(({ keyVersion }) => !journal.has(keyVersion));
  if (missing !== undefined) throw new MissingKeyError(missing.keyVersion);
  const step = { keyVersion: journal.keyVersion, limit: TEXTS_PER_STEP, traceId: `journal-key:${randomUUID()}` };

  let total = 0;
  for (const encryptSome of [
    () => encryptJournalAgain(db, step, (entry) => journal.seal(entry, journal.open(entry))),
    () => encryptReviewsAgain(db, step, (lesson) => review.seal(lesson, review.open(lesson))),
    () => encryptAssistantAgain(db, step, (message) => assistant.sealAgain(message)),
  ]) {
    for (let changed = await encryptSome(); changed > 0; changed = await encryptSome()) total += changed;
  }
  return total;
}
