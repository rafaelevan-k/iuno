import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";

/** What somebody deleted stays in the backups for this long. */
export const BACKUPS_KEPT_DAYS = 30;
const NAME = /^iuno-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z\.backup$/;

/** Windows allows no colon in a name. */
export const nameOfBackup = (takenAt: Date) => `iuno-${takenAt.toISOString().slice(0, 19).replaceAll(":", "-")}Z.backup`;

/** Where the next one goes. Others that use this computer cannot look into the folder. */
export async function placeForBackup(folder: string, now: Date): Promise<string> {
  await mkdir(folder, { recursive: true, mode: 0o700 });
  return join(folder, nameOfBackup(now));
}

/** Deletes the ones of the folder that are too old, going by their names, and leaves every other file alone. */
export async function deleteOldBackups(folder: string, now: Date): Promise<string[]> {
  const old = (await readdir(folder)).filter((name) => {
    const [, day, ...time] = NAME.exec(name) ?? [];
    return day !== undefined && now.getTime() - Date.parse(`${day}T${time.join(":")}Z`) > BACKUPS_KEPT_DAYS * 86_400_000;
  });
  for (const name of old) await rm(join(folder, name));
  return old;
}
