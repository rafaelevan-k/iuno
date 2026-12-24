import { loadEnvironmentFileIfPresent, readApiConfig } from "@iuno/config";
import { createDatabaseClient } from "@iuno/db";

import { replaceJournalKey } from "../journal/replace-key.js";
import { MissingKeyError } from "../text-cipher.js";

async function main(): Promise<string> {
  loadEnvironmentFileIfPresent(new URL("../../../../.env", import.meta.url));
  const { journalKeys } = readApiConfig();
  if (journalKeys === undefined) throw new Error("Isi JOURNAL_ENCRYPTION_KEYS di .env terlebih dahulu.");
  const newest = Math.max(...journalKeys.map(({ version }) => version));
  const database = createDatabaseClient();
  try {
    const changed = await replaceJournalKey(database.db, journalKeys);
    return changed === 0
      ? `Semua jurnal dan percakapan sudah memakai kunci versi ${newest}.`
      : `${changed} jurnal dan pesan Assistant dienkripsi ulang. Semuanya sekarang memakai kunci versi ${newest}, jadi kunci yang lama boleh dihapus dari JOURNAL_ENCRYPTION_KEYS.`;
  } catch (error) {
    if (error instanceof MissingKeyError) throw new Error(`Sebagian jurnal atau percakapan memakai kunci versi ${error.keyVersion}, yang tidak ada di JOURNAL_ENCRYPTION_KEYS. Kembalikan kunci itu dulu.`, { cause: error });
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
