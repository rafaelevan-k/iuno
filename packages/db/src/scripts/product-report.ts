import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";

import { createDatabaseClient } from "../client.js";
import { describeReportLine, readProductReport } from "../product-report.js";

const rootEnvPath = fileURLToPath(new URL("../../../../.env", import.meta.url));
if (existsSync(rootEnvPath)) loadEnvFile(rootEnvPath);

const days = Number(process.argv[2] ?? 30);
if (!Number.isInteger(days) || days < 1 || days > 365) {
  console.error("Jumlah harinya harus antara 1 dan 365, misalnya: pnpm analytics:report 90");
  process.exit(1);
}

const database = createDatabaseClient();
try {
  const lines = await readProductReport(database.db, days);
  console.log(`Laporan produk ${days} hari terakhir`);
  for (const [index, line] of lines.entries()) {
    if (line.area !== lines[index - 1]?.area) console.log(`\n${line.area}`);
    console.log(`  ${describeReportLine(line)}`);
  }
} catch (error) {
  // Driver errors can include connection details, so only the code is shown.
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  const code = typeof cause === "object" && cause !== null && "code" in cause ? String(cause.code) : "UNKNOWN";
  console.error(`Laporan gagal dibuat (${code}).`);
  process.exitCode = 1;
} finally {
  await database.close();
}
