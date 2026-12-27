import { statSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { loadEnvironmentFileIfPresent } from "@iuno/config";
import { createBackup, readDatabaseUrl } from "@iuno/db";

import { BACKUPS_KEPT_DAYS, deleteOldBackups, placeForBackup } from "../backup/folder.js";
import { requireBackupKey } from "./backup-key.js";
import { describeProblem } from "./database-problem.js";

const root = fileURLToPath(new URL("../../../../", import.meta.url));

try {
  loadEnvironmentFileIfPresent(new URL("../../../../.env", import.meta.url));
  // Where the command was typed, not where pnpm runs it.
  const [folder = resolve(root, "backups")] = process.argv.slice(2).map((path) => resolve(process.env.INIT_CWD ?? root, path));
  const key = requireBackupKey();
  const now = new Date();
  const file = await placeForBackup(folder, now);
  const { contents } = await createBackup({ connectionString: readDatabaseUrl("DATABASE_MIGRATION_URL"), key, file });
  const rows = Object.values(contents).reduce((sum, table) => sum + table.rows, 0);
  const number = (value: number) => value.toLocaleString("id-ID", { maximumFractionDigits: 1 });
  console.log(`Cadangan selesai dalam ${number((Date.now() - now.getTime()) / 1_000)} detik: ${number(rows)} baris, ${number(statSync(file).size / 1_048_576)} MB.\n${file}`);
  const deleted = await deleteOldBackups(folder, now);
  if (deleted.length > 0) console.log(`Dihapus karena lebih lama dari ${BACKUPS_KEPT_DAYS} hari: ${deleted.join(", ")}`);
  console.log("Simpan salinannya di luar komputer ini.");
} catch (error) {
  console.error(describeProblem(error, "Cadangan gagal dibuat"));
  process.exitCode = 1;
}
