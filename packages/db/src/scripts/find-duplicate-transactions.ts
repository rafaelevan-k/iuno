import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";

import { createDatabaseClient } from "../client.js";
import {
  groupSuspectedDuplicates,
  listActiveTransactionsForReview,
} from "../maintenance/duplicate-transactions.js";

const rootEnvPath = fileURLToPath(new URL("../../../../.env", import.meta.url));
if (existsSync(rootEnvPath)) loadEnvFile(rootEnvPath);

const database = createDatabaseClient();
try {
  const entries = await listActiveTransactionsForReview(database.db);
  const groups = groupSuspectedDuplicates(entries);

  console.log(`Transaksi aktif diperiksa: ${entries.length}`);
  console.log(`Kelompok dugaan duplikat: ${groups.length}`);
  // Amounts and instrument names stay out of the output on purpose.
  for (const [index, group] of groups.entries()) {
    console.log(`\nKelompok ${index + 1} (${group[0]?.type})`);
    for (const { id, createdAt } of group) {
      console.log(`  ${id}  dicatat ${createdAt.toISOString()}`);
    }
  }
} catch (error) {
  // Driver errors can include connection details, so only the code is shown.
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  const code =
    typeof cause === "object" && cause !== null && "code" in cause
      ? String(cause.code)
      : "UNKNOWN";
  console.error(`Pemeriksaan gagal (${code}).`);
  process.exitCode = 1;
} finally {
  await database.close();
}
