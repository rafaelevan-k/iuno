# Deployment

Web dan API berjalan di Vercel sebagai dua project dari repository yang sama, di region Singapura (`sin1`), dekat database.

**Statusnya: siap, tetapi belum pernah dirilis.** Tidak ada project, database, atau jadwal yang sudah dibuat di layanan luar. Yang sudah dan belum dicoba ada [di bawah](#yang-sudah-dan-belum-dicoba).

## Susunannya

```text
Browser ──> iuno-web (Next.js) ──/api/auth, /api/v1──> iuno-api (Express, satu fungsi) ──> PostgreSQL
                                                          ^            │
                                                          └── QStash <─┘   Upstash Redis: hitungan batas permintaan
```

| | Web | API |
|---|---|---|
| Folder | `apps/web` | `apps/api` |
| Pengaturan | `apps/web/vercel.json` | `apps/api/vercel.json` |
| Titik masuk | Next.js | `index.js`, yang menjalankan `src/vercel.ts` |
| Batas waktu | Bawaan Vercel | 300 detik. Job berhenti sendiri pada 280 detik |

- **Browser hanya mengenal alamat web.** Cookie login milik alamat itu, dan API tidak menerimanya dari situs lain.
- **Web memberi tahu API siapa pengunjungnya.** Vercel menulis ulang `X-Forwarded-For` di setiap project, jadi API hanya akan melihat web. Karena itu web mengirim alamat pengunjung bersama `IUNO_PROXY_SECRET`. Tanpa ini, orang asing bisa menghabiskan jatah percobaan masukmu.
- **Progres rekomendasi mengalir lewat web.** API menutup alirannya setelah 50 detik dan browser menyambung lagi, jauh di bawah batas fungsi.
- **Tidak ada rilis otomatis.** `git.deploymentEnabled` bernilai `false`, dan alur rilis hanya bisa dijalankan dengan tangan.

API menolak menyala di Vercel kalau ada pengaturan di bawah yang hilang atau tidak aman. Penyebabnya tertulis di log fungsi, tanpa menampilkan nilainya.

## Variabel

Isi di Vercel, di Settings > Environment Variables, terpisah untuk Production dan Preview. Tandai yang rahasia sebagai **Sensitive**. Arti setiap variabel ada di `.env.example`.

### Project API

| Variabel | Nilai | Rahasia |
|---|---|---|
| `DATABASE_API_URL`, `DATABASE_WORKER_URL` | Dari `pnpm db:create-logins`, lihat [role database](database-roles.md) | Ya |
| `PRODUCTION_DATABASE_REF` | Project ref database **produksi**, juga di Preview | |
| `BETTER_AUTH_SECRET`, `JOURNAL_ENCRYPTION_KEYS` | Kalau databasenya sudah kamu pakai, **sama dengan di `.env`**. Selain itu, buat baru | Ya |
| `BETTER_AUTH_URL`, `CORS_ALLOWED_ORIGINS` | Alamat web, seperti `https://iuno.example.com` | |
| `IUNO_OWNER_EMAIL` | Emailmu | |
| `IUNO_PROXY_SECRET` | Baru, sama dengan di project web | Ya |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Dari Upstash Redis | Token |
| `JOB_DRIVER` | `qstash` | |
| `JOB_WORKER_URL` | Alamat API | |
| `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | Dari Upstash QStash | Ya |
| `QSTASH_URL` | Hanya kalau region akunnya bukan bawaan | |
| `TRUST_PROXY` | `1` | |
| `NODEJS_HELPERS` | `0` | |
| `ENABLE_EXPERIMENTAL_COREPACK` | `1`, supaya versi pnpm mengikuti `package.json` | |
| `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Opsional, untuk [notifikasi](notifications.md). Kuncinya sama dengan di `.env` | Kunci |
| Kunci AI, `EODHD_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SENTRY_DSN` | Opsional | Ya |

**Jangan** mengisi yang berikut:

- `DATABASE_URL` dan `DATABASE_MIGRATION_URL`: server tidak membutuhkannya, dan keduanya bisa mengubah segalanya.
- `NODE_ENV`: titik masuknya mengisi sendiri. Kalau diisi di Vercel, alat untuk membangun tidak ikut terpasang.
- `IUNO_RELEASE`: diisi alur rilis.

### Project web

| Variabel | Nilai | Rahasia |
|---|---|---|
| `IUNO_API_URL` | Alamat API, dengan `https://`. Dibaca saat membangun | |
| `IUNO_PROXY_SECRET` | Sama dengan di project API | Ya |
| `ENABLE_EXPERIMENTAL_COREPACK` | `1` | |
| `SENTRY_DSN` | Opsional. Ikut tersimpan di file JavaScript | |

### GitHub

Buat dua environment, `production` dan `preview`, di Settings > Environments. Di `production`, izinkan hanya branch `main`, dan minta persetujuanmu sebelum berjalan.

| Nama | Jenis | Nilai |
|---|---|---|
| `VERCEL_TOKEN` | Secret | Token Vercel, dengan masa berlaku |
| `DATABASE_MIGRATION_URL` | Secret | Alamat pemilik database, lewat **session pooler** (port 5432). Runner GitHub tidak punya IPv6 untuk koneksi langsung |
| `VERCEL_ORG_ID`, `VERCEL_API_PROJECT_ID`, `VERCEL_WEB_PROJECT_ID` | Variable | Dari pengaturan tim dan project di Vercel |
| `WEB_ORIGIN`, `API_ORIGIN` | Variable | Kedua alamat, tanpa garis miring di akhir |

## Preview

Preview adalah Iuno yang lengkap dengan data contoh, untuk mencoba rilis sebelum produksi. Ia tidak berbagi apa pun dengan produksi:

- **Database:** project Supabase tersendiri. API menolak menyala kalau alamatnya memuat `PRODUCTION_DATABASE_REF`.
- **Upstash:** database Redis tersendiri, dan QStash dari akun atau tim lain. Satu akun QStash hanya punya satu token, jadi token preview yang bocor bisa mengirim pesan ke produksi.
- **Rahasia:** semuanya dibuat baru.
- **Alamat:** tetap, seperti `iuno-web-preview.vercel.app`. Setiap deployment punya alamat acak, padahal cookie, `BETTER_AUTH_URL`, dan QStash butuh alamat yang tidak berubah. Alur rilis memindahkan alamat tetap itu.

## Menyiapkan pertama kali

1. **Vercel:** buat project `iuno-api` (Root Directory `apps/api`) dan `iuno-web` (Root Directory `apps/web`), dengan Node.js 24.x. Jangan sambungkan repository-nya. Untuk keduanya:
   - nyalakan *Automatically expose System Environment Variables*. API menolak menyala tanpa itu;
   - matikan *Vercel Authentication* di Deployment Protection. Kalau menyala, web, QStash, dan uji asap tidak bisa mencapai preview. Iuno memeriksa sesi, asal permintaan, dan tanda tangan sendiri.
2. **Database:** buat [cadangan](backup.md), lalu ikuti [peralihan role](database-roles.md#peralihan).
3. **Upstash:** buat Redis di Singapura, lalu catat token dan kedua kunci QStash.
4. **Isi semua variabel** di atas.
5. **Rilis ke preview**, lalu ke produksi.
6. **Jadwal QStash:** `*/5 * * * *`, metode POST, ke `<alamat API>/v1/jobs/tick`. Tanpa ini tidak ada pekerjaan berkala, dan [Kesehatan sistem](health.md) akan memberi tahu.
7. **Kalau belum punya akun, daftar segera setelah rilis pertama.** Pendaftaran pertama tidak memeriksa kepemilikan email. Kalau databasenya sudah kamu pakai, akunmu sudah ada. Passkey terikat pada alamat, jadi daftarkan lagi di alamat baru.
8. **Login Google**, kalau dipakai: tambahkan `<alamat web>/api/auth/callback/google` di Google Cloud Console.

## Merilis

1. Pastikan CI lulus di `main`.
2. Kalau ada migration baru, baca dulu [aturannya](#migration) dan buat [cadangan](backup.md).
3. Di GitHub, buka Actions > Release > Run workflow. Pilih `preview`, lalu ulangi untuk `production`.

Alurnya berurutan, dan berhenti di langkah pertama yang gagal:

1. menolak produksi kalau commit-nya bukan dari `main` atau belum lulus CI;
2. menjalankan `pnpm db:migrate`;
3. merilis API, lalu menunggu `/v1/ready`;
4. merilis web;
5. menjalankan uji asap.

### Migration

Migration berjalan sebelum rilis, jadi selama beberapa menit versi lama memakai skema baru. Setelah rollback pun begitu. Karena itu setiap migration harus bisa dipakai versi sebelumnya:

- **Boleh langsung:** tabel baru, kolom baru yang boleh kosong atau punya nilai bawaan, indeks baru, hak tambahan.
- **Dua rilis:** menghapus atau mengganti nama. Rilis pertama berhenti memakainya, rilis kedua menghapusnya.
- **Tidak ada migration mundur.** Kesalahan diperbaiki dengan migration berikutnya.

## Uji asap

```bash
pnpm smoke https://iuno.example.com https://iuno-api.example.com [ID lengkap commit]
```

Alur rilis menjalankannya sendiri. Uji ini tidak mengubah data, jadi aman untuk produksi kapan saja. Yang tercatat hanya satu percobaan masuk yang gagal.

| Yang diperiksa | Kenapa |
|---|---|
| Versi yang menjawab adalah versi yang dirilis | Setelah rollback, Vercel tidak memindahkan alamat ke rilis baru |
| Halaman login, CSP, HSTS, manifest, service worker, dan halaman tanpa koneksi | Dibuat saat membangun, dan bisa hilang di hosting |
| Web mencapai API, dan API mencapai database | |
| API berjalan di Singapura | |
| Data ditolak tanpa sesi, perubahan dari situs lain ditolak | |
| Alamat pengunjung sampai ke API, dan alamat palsu tidak dipercaya | Salah satu nilai yang keliru membuka atau mengunci batas percobaan masuk |
| Endpoint job menolak permintaan tanpa tanda tangan | |

Sesudahnya, periksa dengan akunmu sendiri: masuk, buka Ringkasan, minta satu rekomendasi dan lihat progresnya berjalan, lalu buka Kesehatan sistem setelah 10 menit untuk memastikan jadwalnya datang.

## Rollback

Pemeriksaan sebelum dan sesudahnya ada di [runbook](runbooks/release-rollback.md).

Kembalikan **web dulu, lalu API**, karena web baru bisa saja memakai API baru. Database tidak ikut mundur, dan tidak perlu.

1. Cari deployment sebelumnya di dashboard, atau dengan `vercel list iuno-web --environment production`.
2. `vercel rollback <alamat deployment web>`, lalu `vercel rollback <alamat deployment API>`.
3. Jalankan uji asap dengan ID commit lama.

Yang perlu diingat:

- **Rilis berikutnya tidak otomatis tayang.** Vercel mematikan pemindahan alamat setelah rollback. Jalankan `vercel promote <alamat deployment>` untuk API lalu web. Uji asap gagal kalau ini terlewat.
- **Variabel tidak ikut mundur.** Deployment lama memakai nilai saat ia dibangun, jadi ia tidak bisa bekerja kalau rahasianya sudah dicabut sejak itu.
- **Kalau data yang rusak**, rollback tidak menolong. [Pulihkan dari cadangan](backup.md#memulihkan).

## Mencoba di komputer sendiri

```bash
pnpm release:rehearse
```

Ini membangun keduanya dengan pengaturan produksi, lalu menjalankannya dengan PostgreSQL 17 sementara dan tiruan Vercel, QStash, serta Redis. Tidak ada layanan luar yang disentuh. Setelah uji asap, ia mendaftar, memakai Iuno, memeriksa cookie, dan memastikan progres mengalir selagi job berjalan. Butuh `openssl` dan port 3443 sampai 3447. CI menjalankannya juga.

Untuk hasil `vercel build`, beri foldernya: `pnpm --filter @iuno/e2e release:rehearse --api <folder index.func> --web <folder repository tempat web dibangun>`. Folder `index.func` adalah hasil `vercel build --standalone`, dan boleh dipindah ke luar repository.

## Yang sudah dan belum dicoba

Diperiksa 27 Desember 2026.

| Sudah, di komputer | Belum, karena butuh akun |
|---|---|
| `vercel build --prod` untuk kedua project dengan CLI 69.10.0 | `vercel deploy`, dan alur rilis di GitHub |
| Uji asap dan pemakaian terhadap hasil build itu, dengan API yang dijalankan di luar repository | Region, batas waktu, dan pengaliran jawaban di Vercel |
| Job lewat tiruan QStash dengan tanda tangan yang diperiksa | QStash dan Redis sungguhan |
| Migration dan kedua role di PostgreSQL 17 | Migration 0027 ke atas dan role-nya di Supabase |

Batas bawaan yang berlaku: isi permintaan ke fungsi Vercel paling besar 4,5 MB. Berkas impor Iuno paling besar 2 MB, dan kiriman sinkronisasi 4 MB.
