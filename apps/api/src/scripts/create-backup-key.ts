import { randomBytes } from "node:crypto";

import { saveKey } from "./save-key.js";

saveKey("BACKUP_ENCRYPTION_KEY", randomBytes(32).toString("base64url"), {
  taken: "Cadangan yang sudah dibuat hanya bisa dibuka dengan kunci itu. Kalau memang ingin menggantinya, simpan dulu kunci lamanya, lalu kosongkan nilainya.",
  saved: "Kunci cadangan dibuat dan disimpan di .env tanpa ditampilkan. Salin sekarang ke pengelola password: tanpa kunci ini, cadangan tidak bisa dibuka oleh siapa pun.",
});
