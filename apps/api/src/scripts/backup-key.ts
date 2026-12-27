import { readBackupKey } from "@iuno/config";

export function requireBackupKey(): Buffer {
  const key = readBackupKey();
  if (key === undefined) throw new Error("BACKUP_ENCRYPTION_KEY di .env belum terisi. Buat dengan pnpm db:create-backup-key, atau isi dengan kunci yang dulu dipakai untuk cadangannya.");
  return key;
}
