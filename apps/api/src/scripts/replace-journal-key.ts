import { loadEnvironmentFileIfPresent, readApiConfig } from "@iuno/config";
import { createDatabaseClient } from "@iuno/db";

import { JournalCipher, MissingJournalKeyError } from "../journal/cipher.js";
import { replaceJournalKey } from "../journal/replace-key.js";

async function main(): Promise<string> {
  loadEnvironmentFileIfPresent(new URL("../../../../.env", import.meta.url));
  const { journalKeys } = readApiConfig();
  if (journalKeys === undefined) throw new Error("Isi JOURNAL_ENCRYPTION_KEYS di .env terlebih dahulu.");
  const cipher = new JournalCipher(journalKeys);
  const database = createDatabaseClient();
  try {
    const changed = await replaceJournalKey(database.db, cipher);
    return changed === 0
      ? `Semua jurnal sudah memakai kunci versi ${cipher.keyVersion}.`
      : `${changed} jurnal dienkripsi ulang. Semuanya sekarang memakai kunci versi ${cipher.keyVersion}, jadi kunci yang lama boleh dihapus dari JOURNAL_ENCRYPTION_KEYS.`;
  } catch (error) {
    if (error instanceof MissingJournalKeyError) throw new Error(`Sebagian jurnal memakai kunci versi ${error.keyVersion}, yang tidak ada di JOURNAL_ENCRYPTION_KEYS. Kembalikan kunci itu dulu.`, { cause: error });
    // Driver errors can include connection details, so only the code is shown.
    const cause = error instanceof Error ? error.cause : undefined;
    if (typeof cause === "object" && cause !== null && "code" in cause) throw new Error(`Database menolak perubahan (${String(cause.code)}).`, { cause: error });
    throw error;
  } finally {
    await database.close();
  }
}

try {
  console.log(await main());
} catch (error) {
  console.error(error instanceof Error ? error.message : "Kunci jurnal gagal diganti.");
  process.exitCode = 1;
}
