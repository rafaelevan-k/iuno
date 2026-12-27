# Kecepatan dan ketahanan API

API harus menjawab 95 dari 100 permintaan dalam 800 ms, kecuali yang menunggu AI (PRD §18). Halaman ini memuat cara
mengukurnya, hasilnya, dan apa yang terjadi kalau database, sumber harga, atau AI sedang terganggu. Kecepatan halaman ada
di [web-performance.md](web-performance.md); hitungan kinerja portofolio ada di [performance.md](performance.md).

## Data uji

Satu akun yang sudah memakai Iuno selama lima tahun:

| Isi | Jumlah |
|---|---|
| Transaksi | 5.000, di 40 instrumen, tanpa penjualan yang melebihi unit |
| Harga harian | 261.000, untuk 200 instrumen di setiap hari kerja |
| Stock split | 10 |
| Pantauan, jurnal, rekomendasi, percakapan | 60, 150, 12, 12 |
| Notifikasi, job, jawaban sumber harga, pemakaian AI, peristiwa | masing-masing sekitar 3.000 |

API berjalan di prosesnya sendiri dengan PostgreSQL 17 sungguhan. Di antara keduanya ada jeda 2 ms untuk setiap
tanya-jawab, seperti server dan database di region yang sama. Setiap permintaan dikirim setelah yang sebelumnya dijawab,
dan pekerjaan di belakang layar ditunggu sampai selesai.

## Menjalankannya

```bash
pnpm perf:api                                  # semua rute, 40 putaran, sekitar 20 menit
pnpm perf:api --only dashboard --rounds 10     # satu skenario
pnpm perf:api --save sebelum.json              # simpan hasilnya
pnpm perf:api --compare sebelum.json           # tampilkan di samping hasil baru
pnpm perf:api --round-trip 20                  # database yang jauh
```

Perintah ini membuat database sementaranya sendiri dan tidak membaca `.env`. Kalau ada rute yang p95-nya 800 ms atau
lebih, perintahnya gagal.

`pnpm test` memakai skenario yang sama dengan data kecil. Yang diperiksa bukan waktu, karena itu bergantung pada mesin,
tetapi **berapa kali API bertanya ke database**: jumlahnya harus sama setelah datanya digandakan. Rute baru yang belum
punya skenario di `apps/api/src/testing/performance/scenarios.ts` juga membuat test gagal.

## Hasil (27 Desember 2026)

Dari 138 jenis permintaan, 29 dulu melewati 800 ms. Sekarang tidak ada; yang paling lama 616 ms. "Tanya-jawab" adalah
berapa kali API menunggu database.

| Rute | p95 sebelum (ms) | p95 sesudah (ms) | Median sesudah (ms) | Tanya-jawab sebelum | Sesudah |
|---|---:|---:|---:|---:|---:|
| `POST /v1/imports/prices/commit (500 rows)` | 34.921 | 321 | 285 | 46 | 40 |
| `GET /v1/instruments` | > 20.000 | 44 | 40 | 10 | 10 |
| `GET /v1/instruments (every filter)` | > 20.000 | 46 | 41 | 10 | 10 |
| `GET /v1/watchlist` | 18.258 | 83 | 76 | 22 | 22 |
| `POST /v1/watchlist` | 17.917 | 150 | 142 | 46 | 43 |
| `POST /v1/market-snapshots` | 17.583 | 172 | 165 | 48 | 42 |
| `PUT /v1/watchlist/:itemId` | 17.154 | 146 | 136 | 44 | 41 |
| `DELETE /v1/watchlist/:itemId` | 17.070 | 104 | 98 | 32 | 29 |
| `POST /v1/sync/batch (as many as allowed)` | 9.457 | 616 | 555 | 1306 | 176 |
| `GET /v1/instruments/compare` | 2.753 | 129 | 117 | 134 | 30 |
| `GET /v1/data-health` | 1.705 | 187 | 175 | 42 | 42 |
| `POST /v1/sync/conflicts/:operationId/preview` | 1.561 | 246 | 216 | 40 | 35 |
| `GET /v1/system-health` | 1.139 | 432 | 255 | 68 | 68 |
| `POST /v1/instruments/:instrumentId/merge` | 1.031 | 135 | 130 | 42 | 39 |
| `GET /v1/portfolio/performance (all)` | 1.000 | 576 | 513 | 21 | 25 |
| `PUT /v1/behavior/signals/:signalId/correction` | 980 | 102 | 91 | 28 | 25 |
| `POST /v1/portfolio/transactions (purchase)` | 978 | 129 | 122 | 33 | 33 |
| `DELETE /v1/portfolio/transactions/:transactionId` | 975 | 87 | 81 | 27 | 21 |
| `POST /v1/sync/batch (1 change)` | 975 | 96 | 80 | 32 | 23 |
| `PUT /v1/portfolio/transactions/:transactionId` | 971 | 95 | 89 | 29 | 23 |
| `GET /v1/data-sources` | 967 | 114 | 105 | 20 | 20 |
| `POST /v1/data-health/refresh` | 946 | 165 | 159 | 36 | 36 |
| `DELETE /v1/portfolio/transactions/:transactionId (purchase)` | 925 | 111 | 102 | 27 | 27 |
| `DELETE /v1/journal/:entryId` | 924 | 99 | 93 | 26 | 23 |
| `PUT /v1/journal/:entryId` | 918 | 164 | 112 | 30 | 29 |
| `POST /v1/behavior/signals/:signalId/dismiss` | 880 | 93 | 90 | 28 | 25 |
| `POST /v1/journal/:entryId/restore` | 868 | 109 | 100 | 28 | 25 |
| `POST /v1/imports/indicators (60 values)` | 849 | 82 | 75 | 260 | 21 |
| `DELETE /v1/behavior/signals/:signalId` | 805 | 81 | 78 | 24 | 21 |

<details>
<summary>109 permintaan lain, yang dulu sudah di bawah 800 ms</summary>

| Rute | p95 sebelum (ms) | p95 sesudah (ms) | Median sesudah (ms) | Tanya-jawab sebelum | Sesudah |
|---|---:|---:|---:|---:|---:|
| `GET /v1/assistant/options` | 777 | 169 | 161 | 72 | 76 |
| `PATCH /v1/instruments/:instrumentId` | 739 | 82 | 77 | 26 | 23 |
| `POST /v1/imports/:importId/rollback` | 719 | 131 | 124 | 31 | 25 |
| `GET /v1/portfolio/performance (1y)` | 707 | 251 | 214 | 21 | 25 |
| `POST /v1/risk-assessments` | 687 | 116 | 112 | 35 | 32 |
| `PUT /v1/outcome-reviews/:reviewId/completion` | 659 | 251 | 227 | 32 | 44 |
| `POST /v1/scenarios` | 653 | 132 | 127 | 33 | 37 |
| `GET /v1/portfolio/performance (1m)` | 640 | 140 | 128 | 21 | 25 |
| `GET /v1/portfolio/summary` | 621 | 171 | 146 | 21 | 25 |
| `PUT /v1/settings` | 606 | 94 | 90 | 28 | 25 |
| `POST /v1/imports/prices/preview (500 rows)` | 599 | 208 | 193 | 21 | 21 |
| `GET /v1/portfolio/summary (last year)` | 538 | 135 | 120 | 17 | 21 |
| `PUT /v1/outcome-reviews/:reviewId/due-date` | 537 | 102 | 97 | 30 | 27 |
| `POST /v1/instruments` | 435 | 77 | 71 | 24 | 21 |
| `GET /v1/instruments/:instrumentId/metrics` | 398 | 105 | 80 | 26 | 34 |
| `GET /v1/watchlist/:itemId` | 379 | 76 | 71 | 22 | 22 |
| `GET /v1/instruments/:instrumentId/prices (all versions)` | 366 | 67 | 64 | 18 | 18 |
| `GET /v1/instruments/:instrumentId` | 331 | 39 | 36 | 10 | 10 |
| `POST /v1/product-events` | 330 | 36 | 33 | 10 | 10 |
| `POST /v1/recommendation-jobs/:jobId/retry` | 324 | 189 | 179 | 74 | 70 |
| `POST /v1/recommendations/:recommendationId/decision` | 316 | 102 | 96 | 30 | 27 |
| `POST /v1/imports/transactions/preview (1,000 rows)` | 312 | 247 | 218 | 32 | 35 |
| `GET /v1/assistant/threads/:threadId` | 298 | 52 | 49 | 18 | 15 |
| `POST /v1/recommendation-requests` | 285 | 171 | 162 | 67 | 66 |
| `POST /v1/imports/transactions/commit (100 rows)` | 278 | 238 | 209 | 34 | 33 |
| `POST /v1/instruments/:instrumentId/corporate-actions` | 270 | 106 | 101 | 31 | 31 |
| `POST /v1/sync/conflicts/:operationId/resolve` | 263 | 148 | 115 | 40 | 31 |
| `POST /v1/portfolio/transactions` | 257 | 100 | 90 | 29 | 23 |
| `DELETE /v1/instruments/:instrumentId/corporate-actions/:actionId` | 247 | 101 | 93 | 29 | 29 |
| `GET /v1/outcome-reviews/:reviewId` | 239 | 243 | 225 | 22 | 45 |
| `POST /v1/imports/transactions/preview (100 rows)` | 221 | 191 | 174 | 32 | 35 |
| `POST /v1/recommendation-jobs/:jobId/cancel` | 211 | 195 | 127 | 31 | 30 |
| `PATCH /v1/onboarding` | 197 | 90 | 84 | 42 | 39 |
| `POST /v1/consents` | 184 | 81 | 78 | 28 | 25 |
| `GET /v1/outcome-reviews` | 182 | 41 | 38 | 10 | 10 |
| `GET /v1/onboarding` | 178 | 59 | 57 | 30 | 30 |
| `GET /v1/risk-assessments` | 167 | 58 | 56 | 18 | 18 |
| `POST /api/auth/sign-in/email` | 148 | 131 | 123 | 10 | 10 |
| `GET /v1/instruments/:instrumentId/prices (a year)` | 147 | 66 | 63 | 18 | 18 |
| `POST /v1/journal` | 147 | 112 | 105 | 28 | 27 |
| `POST /v1/imports/mappings` | 143 | 68 | 63 | 20 | 19 |
| `GET /v1/recommendations/:recommendationId` | 143 | 88 | 83 | 30 | 30 |
| `POST /v1/privacy/export` | 139 | 97 | 92 | 30 | 27 |
| `POST /v1/behavior/signals/:signalId/confirm` | 132 | 101 | 96 | 30 | 27 |
| `DELETE /v1/imports/mappings/:mappingId` | 129 | 65 | 63 | 20 | 19 |
| `POST /v1/assistant/threads` | 127 | 85 | 79 | 26 | 23 |
| `POST /v1/profile/financial-baselines` | 126 | 90 | 87 | 27 | 24 |
| `PUT /v1/goals/:goalId` | 120 | 102 | 100 | 35 | 32 |
| `POST /v1/goals` | 115 | 96 | 93 | 33 | 30 |
| `DELETE /v1/account` | 112 | 95 | 87 | 28 | 25 |
| `GET /v1/imports/mappings` | 111 | 35 | 34 | 10 | 10 |
| `GET /v1/imports` | 110 | 36 | 34 | 10 | 10 |
| `GET /v1/recommendation-jobs/:jobId/events` | 101 | 65 | 59 | 20 | 17 |
| `POST /v1/indicators` | 95 | 72 | 68 | 24 | 21 |
| `GET /v1/goals` | 92 | 75 | 65 | 21 | 21 |
| `DELETE /v1/push-subscriptions/:subscriptionId` | 86 | 64 | 61 | 20 | 19 |
| `PUT /v1/notification-settings` | 86 | 71 | 68 | 24 | 21 |
| `GET /v1/portfolio/contributions` | 83 | 61 | 40 | 10 | 10 |
| `DELETE /v1/goals/:goalId` | 82 | 68 | 66 | 24 | 21 |
| `GET /v1/sync/changes` | 81 | 59 | 53 | 15 | 15 |
| `DELETE /v1/account/deletion` | 80 | 65 | 62 | 22 | 19 |
| `POST /v1/system-health/jobs/:jobId/retry` | 80 | 244 | 209 | 22 | 22 |
| `POST /v1/push-subscriptions` | 79 | 73 | 68 | 22 | 21 |
| `POST /v1/notifications/read` | 78 | 74 | 70 | 22 | 22 |
| `POST /v1/goals/:goalId/projection` | 78 | 68 | 65 | 21 | 21 |
| `GET /v1/sync/conflicts` | 75 | 64 | 58 | 18 | 18 |
| `GET /v1/privacy/export/:exportId/download (until the file begins)` | 71 | 63 | 60 | 66 | 66 |
| `GET /v1/goals/:goalId` | 69 | 68 | 65 | 21 | 21 |
| `GET /v1/sync/changes (next page)` | 65 | 57 | 53 | 15 | 15 |
| `GET /v1/imports/:importId` | 62 | 39 | 34 | 10 | 10 |
| `GET /v1/behavior/signals` | 61 | 46 | 44 | 14 | 14 |
| `GET /v1/recommendations/:recommendationId/decisions` | 61 | 53 | 45 | 14 | 14 |
| `GET /v1/risk-assessments/current` | 60 | 58 | 56 | 18 | 18 |
| `GET /v1/journal` | 60 | 42 | 39 | 10 | 10 |
| `GET /v1/notifications` | 55 | 48 | 46 | 14 | 14 |
| `GET /v1/account/deletion` | 55 | 45 | 39 | 10 | 10 |
| `GET /v1/outcome-reviews/summary` | 53 | 52 | 49 | 14 | 14 |
| `GET /v1/assistant/messages/:messageId` | 53 | 43 | 42 | 13 | 13 |
| `GET /v1/consents` | 52 | 46 | 44 | 14 | 14 |
| `GET /v1/privacy/export` | 52 | 55 | 46 | 10 | 10 |
| `GET /v1/imports/:importId/rows` | 51 | 50 | 47 | 14 | 14 |
| `GET /v1/behavior/signals/:signalId` | 51 | 46 | 45 | 14 | 14 |
| `GET /v1/recommendations` | 50 | 36 | 33 | 10 | 10 |
| `GET /v1/recommendation-jobs/:jobId` | 50 | 46 | 43 | 13 | 13 |
| `GET /v1/portfolio/transactions/:transactionId` | 49 | 51 | 47 | 14 | 14 |
| `GET /v1/instruments/:instrumentId/corporate-actions` | 49 | 48 | 46 | 14 | 14 |
| `GET /v1/journal/:entryId` | 45 | 39 | 37 | 10 | 10 |
| `GET /v1/assistant/threads` | 43 | 35 | 33 | 10 | 10 |
| `GET /v1/profile/financial-baselines` | 43 | 34 | 32 | 10 | 10 |
| `GET /v1/notifications/:notificationId` | 42 | 35 | 33 | 10 | 10 |
| `GET /v1/portfolio/transactions (one instrument)` | 41 | 44 | 38 | 10 | 10 |
| `GET /v1/portfolio/transactions (search and filter)` | 40 | 41 | 37 | 10 | 10 |
| `GET /v1/portfolio/transactions` | 40 | 44 | 35 | 10 | 10 |
| `GET /v1/notification-settings` | 40 | 35 | 33 | 10 | 10 |
| `GET /v1/indicators/:indicator/values` | 39 | 37 | 34 | 10 | 10 |
| `GET /v1/indicators` | 38 | 40 | 32 | 9 | 9 |
| `GET /v1/push-subscriptions` | 38 | 35 | 34 | 10 | 10 |
| `GET /v1/profile/financial-baselines/current` | 37 | 33 | 32 | 10 | 10 |
| `GET /v1/settings` | 35 | 34 | 32 | 10 | 10 |
| `GET /v1/imports/transactions/template` | 35 | 27 | 22 | 6 | 6 |
| `GET /v1/risk-assessments/questionnaire` | 27 | 22 | 20 | 6 | 6 |
| `GET /v1/scenarios` | 24 | 21 | 20 | 6 | 6 |
| `GET /v1/sign-in-options` | 18 | 8 | 7 | 2 | 2 |
| `GET /v1/assistant/messages/:messageId/events` | – | 56 | 54 | – | 17 |
| `POST /v1/assistant/threads/:threadId/messages` | – | 88 | 84 | – | 25 |
| `POST /v1/assistant/messages/:messageId/cancel` | – | 112 | 91 | – | 25 |
| `DELETE /v1/assistant/threads/:threadId` | – | 63 | 61 | – | 19 |
| `GET /v1/ai/models` | – | 58 | 56 | – | 18 |
| `GET /v1/ai/usage` | – | 89 | 81 | – | 26 |

</details>

- Keduanya diukur di mesin yang sama dengan salinan data yang sama: kode baru 40 putaran, kode lama 5 putaran. Beberapa
  skenario kode lama berhenti lebih awal karena pekerjaan di belakang layarnya tidak selesai dalam dua menit, jadi p95
  "sebelum" di sana berasal dari satu atau dua putaran, atau tidak ada (–).
- "> 20.000" berarti permintaannya dihentikan setelah 20 detik.
- Kode lama mengirim 50 perubahan sekaligus di `sync/batch`, kode baru 10. Untuk 50 perubahan, kode baru butuh lima kali kirim.
- Belasan permintaan yang dikirim halaman Ringkasan bersamaan selesai dalam 476 ms, dari 955 ms dengan satu koneksi database.
- Unduhan ekspor diukur sampai berkasnya mulai datang. Lama seluruhnya bergantung pada ukuran berkas (23 MB di akun ini) dan jaringan.

## Yang membuatnya cepat

- **Harga terakhir dicari per instrumen** lewat indeks (`price-queries.ts`). Dulu daftar instrumen, pantauan, dan peringatan membaca seluruh
  riwayat harga untuk setiap instrumen.
- **Memeriksa penjualan hanya membaca instrumen yang disentuh**, bukan seluruh ledger. Setoran dan penarikan tidak membaca
  apa pun.
- **Yang banyak ditanyakan sekaligus:** metrik, tolok ukur, perbandingan, dan impor indikator.
- **Hitungan hanya mengambil kolom yang dipakai.** Jawaban asli sumber harga ikut terbaca hanya di halaman yang menampilkannya.
- **Pengaturan transaksi dan kuncinya** menjadi satu tanya-jawab, dulu empat.
- **Pola perilaku** dicari sekali untuk perubahan yang beruntun, paling lambat 11 detik setelahnya ([behavior.md](behavior.md)).
- **Antrean offline** dikirim 10 perubahan sekali kirim, dulu 50 ([sync.md](sync.md)).
- **Empat koneksi untuk API.** Ringkasan meminta belasan hal sekaligus. Dengan satu koneksi semuanya antre.

### Aturan saat menambah rute

- Tanyakan ke database sekali untuk semua, bukan sekali per baris.
- Kalau hanya satu instrumen yang berubah, baca hanya instrumen itu.
- Tambahkan skenarionya, lalu jalankan `pnpm perf:api --only <nama>`.

## Saat ada yang terganggu

Dibuktikan oleh `apps/api/src/resilience.concurrency.test.ts`, dengan PostgreSQL sungguhan yang sambungannya dilambatkan atau
dibisukan.

| Gangguan | Yang terjadi |
|---|---|
| **Database lambat** | Satu pertanyaan ke database berhenti setelah 10 detik. API menjawab 503 dengan `Retry-After`. Yang tidak membutuhkan bagian lambat itu tetap jalan |
| **Database diam atau mati** | Koneksi yang tidak bersuara selama 12 detik ditutup, lalu dibuka lagi untuk permintaan berikutnya. Jawabannya juga 503, bukan "kamu belum masuk" |
| **Perubahan yang terputus di tengah jalan** | Tidak tersimpan separuh. Dikirim ulang dengan `Idempotency-Key` yang sama, hasilnya tercatat sekali |
| **Sumber harga mati** | Harga terakhir tetap dipakai dan ditandai `stale`. Sumbernya diberi jeda ([data-sources.md](data-sources.md#saat-sumber-bermasalah)) |
| **AI mati, terlalu lama, atau budget habis** | Rekomendasi tetap jadi dengan kalimat dari Iuno sendiri, dan menyebut alasannya |

Saat API menjawab 503, web menampilkan jawaban terakhir yang tersimpan di perangkat beserta umurnya, dan transaksi serta
jurnal masuk ke antrean ([offline.md](offline.md)). Batas 10 dan 12 detik lebih pendek dari 15 detik yang ditunggu web,
supaya jawabannya sempat sampai. Batas ini hanya untuk permintaan orang; job punya koneksi dan batas waktunya sendiri.

## Yang belum diukur

- Server dan database produksi. Angka di atas dari mesin uji.
- Beberapa pengguna sekaligus. Iuno untuk satu pemilik.
- Database yang jauh: dengan 20 ms per tanya-jawab, rute dengan 40 tanya-jawab butuh hampir satu detik hanya untuk
  menunggu. API harus berada di region yang sama dengan database.
