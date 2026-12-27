# Pekerjaan di luar permintaan (job)

Pekerjaan yang lama atau berkala tidak dijalankan saat pengguna menunggu jawaban API. API menyimpannya di tabel `jobs`, lalu menjalankannya terpisah.

## Prinsip

- **Database yang memutuskan, pengirim hanya mengingatkan.** Sebuah job hanya bisa dimulai kalau barisnya masih `queued` dan waktunya sudah tiba. Pesan yang datang dua kali tidak berefek apa-apa.
- **Handler harus aman diulang.** Kalau proses mati di tengah jalan, job dijalankan lagi dari awal. Menjalankannya dua kali harus memberi hasil yang sama dengan sekali.
- **Payload hanya berisi pengenal.** Data finansial dibaca saat job berjalan, tidak disalin ke antrean.
- **Yang dicatat dari kegagalan hanya kodenya**, bukan pesan error, karena pesan bisa memuat data.
- **Job melanjutkan trace permintaannya.** Trace ID-nya disimpan di `jobs.trace_id` dan diteruskan ke log, jejak audit, dan panggilan AI. Lihat [observability.md](observability.md).

## Status

| Status | Arti |
|---|---|
| `queued` | Menunggu waktunya, termasuk menunggu percobaan ulang |
| `running` | Sedang dikerjakan sampai paling lambat `locked_until` |
| `succeeded` | Selesai. Dihapus setelah 7 hari |
| `dead` | Menyerah (dead letter). Disimpan 90 hari supaya bisa diperiksa dan [dicoba lagi](health.md) |

Setiap percobaan tercatat di `job_attempts`.

- **Percobaan ulang:** bawaannya 5 kali. Jedanya 30 detik, lalu berlipat dua sampai paling lama 1 jam. Separuh jedanya acak, supaya job yang gagal bersamaan tidak kembali bersamaan.
- **Batas waktu:** bawaannya 60 detik per percobaan. Setelah itu `signal` dibatalkan dan percobaan dihitung gagal.
- **`onFailure`:** dipanggil setelah setiap percobaan yang gagal, dengan kode kesalahannya dan apakah akan dicoba lagi, supaya yang menunggu hasilnya diberi tahu.
- **`dedupeKey`:** pekerjaan yang sama hanya diterima sekali per kunci, selama barisnya masih ada.

## Pemulihan (`tick`)

`Jobs.tick()` dipanggil setiap menit oleh `local`, atau oleh jadwal di QStash:

1. mengembalikan job yang pekerjanya hilang ke antrean, atau ke `dead` kalau percobaannya habis;
2. mengirim ulang pesan untuk job yang terlambat lebih dari 2 menit;
3. memulai pekerjaan berkala, satu kali per periode.

Pekerja yang kembali setelah dianggap hilang tidak bisa mengubah hasil percobaan penggantinya.

## Dua cara menjalankan

`JOB_DRIVER` memilih salah satunya. Kode job-nya sama.

### `local` (bawaan)

Timer di dalam proses API. Cukup untuk pengembangan dan satu server yang selalu menyala. Job yang belum selesai saat server mati dilanjutkan setelah server menyala lagi.

### `qstash`

[Upstash QStash](https://upstash.com/docs/qstash) memanggil API pada waktunya. Ini untuk hosting serverless, yang prosesnya tidak selalu menyala. **Belum pernah dicoba dengan akun Upstash sungguhan.**

1. Isi `JOB_DRIVER=qstash`, `JOB_WORKER_URL` (alamat publik API), `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, dan `QSTASH_NEXT_SIGNING_KEY`.
2. Di konsol Upstash, buat schedule tiap 5 menit (`*/5 * * * *`) dengan metode POST ke `<JOB_WORKER_URL>/v1/jobs/tick`. Tanpa ini, pemulihan dan pekerjaan berkala tidak berjalan. Paket gratis menerima 1.000 pesan sehari: jadwal ini memakai 288, sedangkan tiap menit memakai 1.440. Job biasa tidak menunggu jadwal, karena punya pesannya sendiri.

Satu percobaan berhenti sendiri setelah paling lama 280 detik, karena fungsi di Vercel dihentikan pada detik ke-300. Percobaan itu dihitung gagal dan diulang seperti biasa.

`POST /v1/jobs/run` dan `POST /v1/jobs/tick` tidak memakai sesi. Keduanya hanya menerima pesan dengan tanda tangan QStash yang berlaku untuk isi dan alamat itu. Pesan yang sama yang diputar ulang tetap tidak berefek, karena database yang memutuskan. Endpoint ini hanya ada kalau driver-nya `qstash`.

## Batas permintaan lewat Upstash Redis

Hitungan batas permintaan bisa dibagi antarproses dengan salah satu dari:

- `REDIS_URL` (`redis://` atau `rediss://`), untuk server yang bisa menjaga koneksi;
- `UPSTASH_REDIS_REST_URL` dan `UPSTASH_REDIS_REST_TOKEN`, lewat HTTP untuk serverless.

## Job yang ada

| Job | Kapan | Tugas |
|---|---|---|
| `create_recommendation` | Saat rekomendasi diminta | Menyusun [rekomendasi](recommendations.md) |
| `create_data_export` | Saat ekspor diminta | Membuat file [ekspor data](export.md) |
| `delete_expired_records` | Setiap jam | Menghapus data sementara yang masa simpannya habis |
| `delete_due_accounts` | Setiap jam | Menghapus [akun](account-deletion.md) yang masa tenggangnya sudah lewat |
| `refresh_prices` | Jam bursa ([data-sources.md](data-sources.md)) | Mengambil harga otomatis, lalu memeriksa watchlist dan menghitung metrik |
| `calculate_metrics` | Setelah harga dicatat atau diimpor, dan sekali setiap hari | Menyimpan [metrik instrumen](formulas.md) |
| `check_alerts` | Sekali setiap hari | Memeriksa pemberitahuan [watchlist](watchlist.md) |
| `push_notification` | Bersama setiap notifikasi baru | Memberi tahu [perangkat](notifications.md) yang mengaktifkannya |
| `record_portfolio_values` | Sekali setiap hari | Menyimpan [nilai portofolio](performance.md) hari sebelumnya |

## Menambah job

1. Buat dengan `defineJob({ type, payload, run })` dan daftarkan di `apps/api/src/jobs/definitions.ts`.
2. Kalau berkala, tambahkan ke `recurringJobs` dengan `periodOf`, misalnya tanggal hari ini di Jakarta.
3. Lempar `JobError("KODE")` untuk kegagalan yang dikenal. Pakai `{ retry: false }` kalau mencoba lagi tidak akan membantu.
