import { readFileSync, writeFileSync } from "node:fs";

import { fillInEnvironment } from "@iuno/config";

import { createVapidPrivateKey } from "../push/create-key.js";

const file = new URL("../../../../.env", import.meta.url);

try {
  const text = fillInEnvironment(readFileSync(file, "utf8"), { VAPID_PRIVATE_KEY: createVapidPrivateKey() });
  if (text === undefined) {
    throw new Error("VAPID_PRIVATE_KEY di .env sudah terisi, jadi tidak ada yang diubah. Kunci baru membuat semua perangkat harus mengaktifkan notifikasi lagi. Kalau memang itu maumu, kosongkan dulu nilainya.");
  }
  writeFileSync(file, text);
  console.log("Kunci notifikasi dibuat dan disimpan di .env tanpa ditampilkan. Jalankan ulang API supaya dipakai.");
} catch (error) {
  const isMissing = error instanceof Error && "code" in error && error.code === "ENOENT";
  console.error(isMissing ? "Berkas .env belum ada. Salin dulu dari .env.example." : error instanceof Error ? error.message : "Kunci notifikasi gagal dibuat.");
  process.exitCode = 1;
}
