import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { loadEnvironmentFileIfPresent, readApiConfig } from "@iuno/config";
import type { BackupReport } from "@iuno/db";

import { requireBackupKey } from "../../scripts/backup-key.js";
import { describeMoment, describeRestoreProblem } from "../../scripts/describe-restore.js";
import { BUSY } from "../performance/account.js";
import type { Inspection } from "./inspect.js";
import { rehearse, tryBackup } from "./rehearse.js";

const print = (text: string) => process.stdout.write(`${text}\n`);
const tell = (text: string) => process.stderr.write(`${text}\n`);
const number = (value: number) => value.toLocaleString("id-ID", { maximumFractionDigits: 1 });
const seconds = (milliseconds: number) => `${number(milliseconds / 1_000)} detik`;
const rowsOf = ({ contents }: BackupReport) => Object.values(contents).reduce((sum, { rows }) => sum + rows, 0);
const describe = ({ portfolio, recommendations, journal }: Inspection) => [
  `total portofolio Rp${number(Number(portfolio.totalValue))} dari ${number(portfolio.transactionCount)} transaksi`,
  `${recommendations.count} rekomendasi dihitung ulang, ${recommendations.different.length} hasilnya berbeda`,
  journal === undefined ? "jurnal tidak dicoba, karena JOURNAL_ENCRYPTION_KEYS belum terisi" : `${journal.count} jurnal dibuka, ${journal.unreadable} tidak bisa`,
].map((line) => `  ${line}`).join("\n");
const isWhole = ({ recommendations, journal }: Inspection) => recommendations.different.length === 0 && (journal?.unreadable ?? 0) === 0;

async function rehearseWithSample() {
  const { backup, bytes, milliseconds, before, after } = await rehearse(BUSY, tell);
  const isSame = isDeepStrictEqual(before, after);
  print(`Baris di setiap tabel: sama (${number(rowsOf(backup))} baris, ${Object.keys(backup.contents).length} tabel)`);
  print(Object.values(after.users).map(describe).join("\n"));
  for (const [route, answer] of Object.entries(before.answers)) if (!isDeepStrictEqual(answer, after.answers[route])) print(`  BERBEDA: ${route}`);
  print(`Jawaban API sebelum dan sesudah: ${isSame ? "sama" : "BERBEDA"} (${Object.keys(before.answers).length} halaman)`);
  print(`Membuat cadangan ${seconds(milliseconds.backup)} (${number(bytes / 1_048_576)} MB), memulihkan ${seconds(milliseconds.restore)}, menyalakan API ${seconds(milliseconds.start)}.`);
  return isSame && Object.values(after.users).every(isWhole);
}

async function rehearseWithFile(path: string) {
  loadEnvironmentFileIfPresent(new URL("../../../../../.env", import.meta.url));
  const { backup, milliseconds, users } = await tryBackup(resolve(process.env.INIT_CWD ?? "", path), requireBackupKey(), readApiConfig().journalKeys);
  print(`Cadangan dari ${describeMoment(backup.takenAt)} bisa dipulihkan: ${number(rowsOf(backup))} baris sama persis, dalam ${seconds(milliseconds)}.`);
  print(Object.values(users).map(describe).join("\n"));
  return Object.values(users).every(isWhole);
}

/** Without a file with an account of its own; with one, that backup. Neither reaches a real database. */
try {
  const [file, ...rest] = process.argv.slice(2);
  if (rest.length > 0) throw new Error("Cara pakai: pnpm db:rehearse-restore [file cadangan]");
  if (!await (file === undefined ? rehearseWithSample() : rehearseWithFile(file))) {
    tell("Ada yang tidak kembali seperti semula. Lihat docs/backup.md, bagian Kalau latihannya gagal.");
    process.exitCode = 1;
  }
} catch (error) {
  tell(describeRestoreProblem(error));
  process.exitCode = 1;
}
