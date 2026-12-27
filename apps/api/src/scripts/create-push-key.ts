import { createVapidPrivateKey } from "../push/create-key.js";
import { saveKey } from "./save-key.js";

saveKey("VAPID_PRIVATE_KEY", createVapidPrivateKey(), {
  taken: "Kunci baru membuat semua perangkat harus mengaktifkan notifikasi lagi. Kalau memang itu maumu, kosongkan dulu nilainya.",
  saved: "Kunci notifikasi dibuat dan disimpan di .env tanpa ditampilkan. Jalankan ulang API supaya dipakai.",
});
