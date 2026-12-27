# Rahasia dan cara menggantinya

Kalau sesuatu sudah bocor, mulai dari [runbook rahasia bocor](runbooks/leaked-secret.md).

Semua rahasia Iuno ada di environment server. Di komputermu tempatnya `.env`, yang tidak ikut di-commit; di hosting, simpan sebagai rahasia. Browser tidak menerima satu pun, kecuali DSN Sentry yang memang boleh diketahui umum.

## Kapan mengganti

- **Segera**, kalau sebuah nilai pernah tampil di chat, tangkapan layar, log, atau commit, atau kalau perangkat yang menyimpannya hilang. Menghapus commit-nya tidak cukup.
- **Setahun sekali** untuk yang lain.

**Urutan biasa:** buat yang baru, pasang, jalankan ulang API, periksa, lalu cabut yang lama.
**Kalau sudah bocor:** cabut dulu yang lama, walaupun Iuno mati sebentar.

## Daftarnya

| Variabel | Akibat kalau bocor | Akibat menggantinya |
|---|---|---|
| `DATABASE_URL`, `DATABASE_MIGRATION_URL` | Semua data bisa dibaca dan diubah | Koneksi lama putus |
| `DATABASE_RESTORE_URL` | Sama, untuk database tujuan pemulihan | Tidak ada. Kosongkan setelah memulihkan |
| `DATABASE_API_URL`, `DATABASE_WORKER_URL` | Data bisa dibaca, dalam batas [role-nya](database-roles.md) | Koneksi lama putus |
| `BETTER_AUTH_SECRET` | Cookie sesi bisa dipalsukan bersama data dari database | Semua perangkat keluar, kode TOTP lama mati |
| `JOURNAL_ENCRYPTION_KEYS` | Jurnal bisa dibaca bersama isi database | Tidak ada, kalau langkahnya diikuti |
| `BACKUP_ENCRYPTION_KEY` | Cadangan yang juga bocor bisa dibaca | Cadangan lama tetap butuh kunci lama |
| `VAPID_PRIVATE_KEY` | Orang lain bisa mengirim notifikasi atas nama Iuno | Setiap perangkat harus mengaktifkan notifikasi lagi |
| `GOOGLE_CLIENT_SECRET` | Orang lain bisa menyamar sebagai Iuno di depan Google | Tidak ada |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `AI_COMPATIBLE_API_KEY` | Tagihan, dan isi permintaan yang disimpan penyedia | Tidak ada |
| `EODHD_API_KEY` | Jatah panggilan habis | Tidak ada |
| `IUNO_PROXY_SECRET` | Batas percobaan masuk bisa diakali dengan alamat palsu | Tidak ada, kalau langkahnya diikuti |
| `QSTASH_TOKEN` | Orang lain bisa menjadwalkan pesan ke API | Pesan yang sudah dijadwalkan tetap datang |
| `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | Pesan ke endpoint job bisa dipalsukan | Tidak ada, kalau keduanya diperbarui |
| `REDIS_URL`, `UPSTASH_REDIS_REST_TOKEN` | Batas permintaan bisa dihapus | Hitungannya mulai dari nol |
| `SENTRY_DSN` | Laporan palsu bisa dikirim ke Sentry | Web harus dibangun ulang |

## Langkah untuk tiap rahasia

Langkah di sisi Iuno sudah diperiksa di kode. Langkah di layanan luar ditulis dari dokumentasinya, belum dicoba dengan akun sungguhan, dan nama menunya bisa berbeda.

### Password database pemilik

`DATABASE_URL` dan `DATABASE_MIGRATION_URL` memakai password yang sama.

1. Di Supabase, buka pengaturan database, lalu setel ulang password-nya.
2. Tulis password baru di kedua alamat itu, dengan karakter khusus dalam bentuk URL.
3. Jalankan ulang API, lalu buka `GET /v1/ready`.

Password `iuno_api` dan `iuno_worker` tidak ikut berubah.

`DATABASE_RESTORE_URL` hanya terisi selama [memulihkan cadangan](backup.md#memulihkan). Kalau bocor, setel ulang password database tujuannya dengan cara yang sama.

### Login API dan job

1. Kosongkan `DATABASE_API_URL` dan `DATABASE_WORKER_URL` di `.env`.
2. Jalankan `pnpm db:create-logins`. Password lama langsung mati begitu yang baru dibuat, jadi API yang sedang berjalan berhenti bisa bekerja.
3. Salin nilai barunya ke hosting kalau dipakai di sana, lalu jalankan ulang API.

### `BETTER_AUTH_SECRET`

1. Kalau TOTP menyala, matikan dulu di Pengaturan > Keamanan. Rahasia TOTP dan kode cadangan dienkripsi dengan nilai lama dan tidak bisa dibuka lagi.
2. Buat nilai baru dengan perintah di `.env.example`, pasang, lalu jalankan ulang API.
3. Masuk lagi di setiap perangkat, lalu nyalakan TOTP lagi.

Kalau nilainya terlanjur diganti dan kode TOTP ditolak, jalankan `pnpm auth:reset-password --remove-other-methods`. Itu juga menghapus passkey dan tautan Google.

### `JOURNAL_ENCRYPTION_KEYS`

Ikuti [mengganti kunci jurnal](journal.md#mengganti-kunci). Jangan menghapus kunci lama sebelum enkripsi ulangnya selesai. Tanpa kunci itu, jurnal tidak bisa dibuka oleh siapa pun.

Mengganti kunci tidak melindungi salinan database lama yang sudah ikut bocor bersama kunci lamanya. Untuk membaca jurnal di [cadangan](backup.md) lama, kunci lamanya tetap dibutuhkan.

### `BACKUP_ENCRYPTION_KEY`

1. Simpan kunci lama di pengelola password, selama cadangan yang memakainya masih ada.
2. Kosongkan nilainya di `.env`, jalankan `pnpm db:create-backup-key`, lalu simpan juga kunci barunya.
3. Buat cadangan baru dengan `pnpm db:backup`.
4. Kalau kunci lamanya bocor, hapus semua cadangan yang memakainya, termasuk salinannya.

### `VAPID_PRIVATE_KEY`

Kosongkan nilainya di `.env`, jalankan `pnpm push:create-key`, lalu jalankan ulang API. Aktifkan notifikasi lagi di setiap perangkat.

### `GOOGLE_CLIENT_SECRET`

Di Google Cloud Console, tambahkan secret kedua pada OAuth client Iuno, pasang, jalankan ulang API, coba masuk dengan Google, lalu hapus secret yang lama.

### Kunci AI dan harga

Berlaku untuk `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `AI_COMPATIBLE_API_KEY`, dan `EODHD_API_KEY`.

1. Buat kunci baru di dashboard penyedianya. Beri batas belanja kalau tersedia.
2. Pasang, lalu jalankan ulang API.
3. Untuk AI, ajukan satu pertanyaan ke Assistant. Untuk EODHD, lihat sumber harga di Kesehatan sistem.
4. Hapus kunci yang lama di penyedianya.

Kalau penyedianya tidak punya tombol untuk mengganti kunci, minta lewat dukungan mereka.

### `IUNO_PROXY_SECRET`

Hanya dipakai di hosting, dan nilainya harus sama di web dan API.

1. Buat nilai baru dengan perintah di `.env.example`, lalu ganti di kedua project.
2. Rilis API, lalu web. Di antara keduanya semua orang dihitung sebagai satu pengunjung sampai mereka masuk, jadi batasnya lebih cepat habis, tetapi tidak ada yang terbuka.
3. Jalankan [uji asap](deployment.md#uji-asap). Pemeriksaan "Every visitor is counted alone" gagal kalau nilainya berbeda.

### QStash

- **`QSTASH_TOKEN`:** setel ulang di konsol Upstash, pasang, lalu jalankan ulang API.
- **`QSTASH_CURRENT_SIGNING_KEY` dan `QSTASH_NEXT_SIGNING_KEY`:** putar kuncinya di konsol Upstash. Kunci `next` menjadi `current`, dan `next` yang baru dibuat. API masih menerima pesan, karena mengenal keduanya. Pasang kedua nilai baru sebelum memutarnya lagi.

### Redis

Setel ulang password atau token di penyedianya, pasang di `REDIS_URL` atau `UPSTASH_REDIS_REST_TOKEN`, lalu jalankan ulang API. Selama nilainya salah, data tetap bisa dibaca tetapi percobaan masuk ditolak.

### `SENTRY_DSN`

Buat DSN baru di pengaturan proyek Sentry, pasang di API dan di environment yang membangun web, bangun ulang web, lalu matikan DSN yang lama.

## Memastikan identitas server database

`sslmode=require` mengenkripsi koneksi, tetapi percaya pada server mana pun yang menjawab. Untuk memeriksa identitasnya juga:

1. Unduh sertifikat CA dari pengaturan database di Supabase.
2. Jalankan API dengan `NODE_EXTRA_CA_CERTS` berisi letak file itu. Variabel ini dibaca saat Node.js mulai, jadi tidak bisa ditulis di `.env`. Di Vercel cara ini belum dicoba.
3. Ganti `sslmode=require` menjadi `sslmode=verify-full` di setiap alamat database.

Kalau sertifikatnya tidak cocok, API tidak bisa terhubung dan `GET /v1/ready` menjawab 503. Ini sudah dicoba dengan server tiruan, belum dengan Supabase.

## Kalau sebuah rahasia masuk ke Git

1. Ganti rahasianya sekarang, mengikuti langkah di atas.
2. Baru setelah itu bersihkan riwayatnya kalau perlu. Anggap nilai lamanya sudah diketahui orang, karena salinan repository bisa ada di mana saja.

CI memindai seluruh riwayat dengan gitleaks. Untuk memeriksa sebelum push, jalankan `gitleaks git --redact .`.
