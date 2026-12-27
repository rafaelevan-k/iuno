import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { open } from "node:fs/promises";

import { BackupError } from "./error.js";

/** Then come the salt, what was encrypted, and the tag that proves that nothing was changed. */
const MAGIC = Buffer.from("IUNO-BACKUP-1\n");
const SALT_BYTES = 32;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

/** Another key for every file, so that no two are encrypted alike. */
function secretsFor(key: Buffer, salt: Buffer) {
  const derived = Buffer.from(hkdfSync("sha256", key, salt, "iuno backup", KEY_BYTES + 12));
  return [derived.subarray(0, KEY_BYTES), derived.subarray(KEY_BYTES)] as const;
}

/** For the end of a pipeline: turns text into the content of a file. */
export const seal = (key: Buffer) => async function* (source: AsyncIterable<Buffer>) {
  const salt = randomBytes(SALT_BYTES);
  const cipher = createCipheriv("aes-256-gcm", ...secretsFor(key, salt)).setAAD(MAGIC);
  yield Buffer.concat([MAGIC, salt]);
  for await (const chunk of source) yield cipher.update(chunk);
  yield Buffer.concat([cipher.final(), cipher.getAuthTag()]);
};

/** Reads the file once to be sure of it. Only then does anything of it reach whoever asked. */
export async function* unseal(path: string, key: Buffer): AsyncGenerator<Buffer> {
  const file = await open(path);
  try {
    const { size } = await file.stat();
    const start = MAGIC.length + SALT_BYTES;
    const end = size - TAG_BYTES;
    const head = Buffer.alloc(start);
    if (end <= start || (await file.read(head, 0, start, 0)).bytesRead < start || !head.subarray(0, MAGIC.length).equals(MAGIC)) throw new BackupError("not_a_backup");
    const tag = Buffer.alloc(TAG_BYTES);
    await file.read(tag, 0, TAG_BYTES, end);

    const decrypt = async function* () {
      const decipher = createDecipheriv("aes-256-gcm", ...secretsFor(key, head.subarray(MAGIC.length))).setAAD(MAGIC).setAuthTag(tag);
      for await (const chunk of file.createReadStream({ start, end: end - 1, autoClose: false })) yield decipher.update(chunk as Buffer);
      try {
        yield decipher.final();
      } catch {
        throw new BackupError("damaged_or_other_key");
      }
    };
    for await (const chunk of decrypt()) void chunk;
    yield* decrypt();
  } finally {
    await file.close();
  }
}
