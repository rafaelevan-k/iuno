import { readFileSync, writeFileSync } from "node:fs";

import { fillInEnvironment, loadEnvironmentFileIfPresent } from "@iuno/config";
import { createDatabaseClient, createLogins, readDatabaseUrl } from "@iuno/db";

const file = new URL("../../../../.env", import.meta.url);
const variablesFor = ({ api, worker }: { api: string; worker: string }) => ({ DATABASE_API_URL: api, DATABASE_WORKER_URL: worker });

/** Driver errors can include connection details, so only the code is shown. */
function explain(error: unknown): string {
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  const code = typeof cause === "object" && cause !== null && "code" in cause ? String(cause.code) : undefined;
  if (code === "ENOENT") return "Berkas .env belum ada. Salin dulu dari .env.example.";
  if (code === "42704") return "Role-nya belum ada di database. Jalankan dulu pnpm db:migrate.";
  if (code !== undefined) return `Login database gagal dibuat (${code}). Isi .env tidak berubah.`;
  return error instanceof Error ? error.message : "Login database gagal dibuat. Isi .env tidak berubah.";
}

try {
  const before = readFileSync(file, "utf8");
  // Asked before anything happens: a new password locks out whoever still uses the old one.
  if (fillInEnvironment(before, variablesFor({ api: "x", worker: "x" })) === undefined) {
    throw new Error("DATABASE_API_URL atau DATABASE_WORKER_URL di .env sudah terisi, jadi tidak ada yang diubah. Password baru langsung mematikan yang lama. Kalau memang itu maumu, kosongkan dulu keduanya.");
  }
  loadEnvironmentFileIfPresent(file);
  const owner = createDatabaseClient({ connectionString: readDatabaseUrl("DATABASE_MIGRATION_URL") });
  try {
    const text = fillInEnvironment(before, variablesFor(await createLogins(owner.db, readDatabaseUrl("DATABASE_URL"))));
    if (text !== undefined) writeFileSync(file, text);
  } finally {
    await owner.close();
  }
  console.log("Login untuk API dan job dibuat, dicoba, dan disimpan di .env tanpa ditampilkan. Jalankan ulang API supaya dipakai. Untuk kembali seperti semula, kosongkan DATABASE_API_URL dan DATABASE_WORKER_URL.");
} catch (error) {
  console.error(explain(error));
  process.exitCode = 1;
}
