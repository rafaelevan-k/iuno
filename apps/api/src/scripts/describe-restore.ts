import { BackupError } from "@iuno/db";

import { describeProblem } from "./database-problem.js";

const EXPLAINED: Partial<Record<BackupError["code"], string>> = {
  not_a_backup: "File itu bukan cadangan Iuno, atau terpotong.",
  damaged_or_other_key: "Cadangannya tidak bisa dibuka: filenya rusak, atau dibuat dengan BACKUP_ENCRYPTION_KEY yang lain.",
  not_empty: "Database tujuannya sudah berisi tabel. Tidak ada yang ditimpa; pakai database yang masih kosong.",
  unknown_version: "Cadangannya dibuat oleh versi Iuno yang lebih baru. Perbarui kodenya dulu.",
};

/** When a backup was taken, for whoever reads it here. */
export const describeMoment = (moment: string) => `${new Date(moment).toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jakarta" })} WIB`;

/** Why a backup did not come back, and that nothing of it stayed behind. */
export const describeRestoreProblem = (error: unknown) =>
  (error instanceof BackupError ? EXPLAINED[error.code] : undefined)
  ?? (error instanceof Error && "code" in error && error.code === "ENOENT" ? "File cadangannya tidak ditemukan." : `${describeProblem(error, "Cadangan gagal dipulihkan")}\nDatabase tujuannya tidak berubah.`);
