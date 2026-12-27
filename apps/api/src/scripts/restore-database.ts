import { resolve } from "node:path";

import { loadEnvironmentFileIfPresent } from "@iuno/config";
import { readDatabaseUrl, restoreBackup } from "@iuno/db";

import { requireBackupKey } from "./backup-key.js";
import { describeMoment, describeRestoreProblem } from "./describe-restore.js";

try {
  const [file, ...rest] = process.argv.slice(2);
  if (file === undefined || rest.length > 0) throw new Error("Cara pakai: pnpm db:restore <file cadangan>\nTujuannya adalah database kosong di DATABASE_RESTORE_URL.");
  loadEnvironmentFileIfPresent(new URL("../../../../.env", import.meta.url));
  const startedAt = Date.now();
  const { takenAt, contents } = await restoreBackup({ connectionString: readDatabaseUrl("DATABASE_RESTORE_URL"), key: requireBackupKey(), file: resolve(process.env.INIT_CWD ?? "", file) });
  const rows = Object.values(contents).reduce((sum, table) => sum + table.rows, 0);
  console.log(`Dipulihkan dalam ${((Date.now() - startedAt) / 1_000).toLocaleString("id-ID", { maximumFractionDigits: 1 })} detik: ${rows.toLocaleString("id-ID")} baris di ${Object.keys(contents).length} tabel, semuanya sama dengan cadangan dari ${describeMoment(takenAt)}.`);
  console.log("Langkah berikutnya ada di docs/backup.md, bagian Memulihkan.");
} catch (error) {
  console.error(describeRestoreProblem(error));
  process.exitCode = 1;
}
