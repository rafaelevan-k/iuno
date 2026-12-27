import { readFileSync, writeFileSync } from "node:fs";

import { fillInEnvironment } from "@iuno/config";

const file = new URL("../../../../.env", import.meta.url);

/** Writes a new key into .env without showing it, unless there is one already. */
export function saveKey(name: string, value: string, { taken, saved }: { taken: string; saved: string }): void {
  try {
    const text = fillInEnvironment(readFileSync(file, "utf8"), { [name]: value });
    if (text === undefined) throw new Error(`${name} di .env sudah terisi, jadi tidak ada yang diubah. ${taken}`);
    writeFileSync(file, text);
    console.log(saved);
  } catch (error) {
    const isMissing = error instanceof Error && "code" in error && error.code === "ENOENT";
    console.error(isMissing ? "Berkas .env belum ada. Salin dulu dari .env.example." : error instanceof Error ? error.message : `${name} gagal dibuat.`);
    process.exitCode = 1;
  }
}
