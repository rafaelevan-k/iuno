# Iuno

Iuno Investment Assistant dikelola sebagai monorepo pnpm + Turborepo.

## Struktur repository

```text
apps/
  api/        # Express REST API
  e2e/        # Uji end-to-end di browser
  web/        # Next.js PWA
docs/         # PRD, aturan produk dan desain, checklist implementasi
packages/
  ai/         # Prompt, skema, dan adapter model AI
  backtest/   # Uji bobot rekomendasi dengan data masa lalu
  config/     # Shared environment validation
  contracts/  # Zod schemas, DTO types, dan OpenAPI 3.1
  db/         # Drizzle schema, migrations, dan repositories
  domain/     # Pure portfolio analytics dan financial eligibility gates
  telemetry/  # Log, trace, metrik, dan penyaringnya
```

Workspace root sudah mencakup `apps/*` dan `packages/*`, sehingga aplikasi API dan shared packages dari PRD dapat ditambahkan tanpa membuat repository Git terpisah.

## Menjalankan project

```bash
corepack enable
pnpm install
pnpm dev
```

Buka `http://localhost:3000`. Perintah lain yang tersedia dari root:

```bash
pnpm lint
pnpm build
pnpm check
```

Untuk menjalankan script frontend secara langsung:

```bash
pnpm --filter @iuno/web dev
```

Untuk menjalankan backend Express di `http://localhost:3001`:

```bash
pnpm dev:api
```

Endpoint awal yang tersedia:

- `GET /v1` — metadata versi API
- `GET /v1/health` — health check proses API
- `GET /v1/ready` — cek koneksi database; 503 bila database tidak bisa dihubungi
- `GET /v1/sign-in-options` — cara login yang tersedia
- `GET /v1/openapi.json` — dokumen OpenAPI 3.1

Selain empat alamat pertama, semua `/v1` menjawab 401 tanpa login, termasuk route
baru yang ditambahkan nanti. Perubahan data juga harus dikirim dari alamat di
`CORS_ALLOWED_ORIGINS`. Batas permintaan dihitung terpisah untuk membaca,
mengubah, login, dan AI; isi `REDIS_URL` bila API berjalan di lebih dari satu proses.

Setiap mutasi wajib mengirim header `Idempotency-Key` berisi UUID. Kirim ulang
permintaan yang sama dengan kunci yang sama; kirim `If-Match` berisi `ETag`
terakhir agar perubahan yang lebih baru tidak tertimpa.

## Akun dan login

Isi `IUNO_OWNER_EMAIL` dan `BETTER_AUTH_SECRET` di `.env`, lalu jalankan
`pnpm db:migrate`. Buka `http://localhost:3000/login` untuk membuat akun atau masuk. Hanya email itu yang bisa punya
akun, dan akunnya hanya bisa dibuat sekali. **Buat akunmu sebelum API dibuka ke
internet**, karena pendaftaran pertama tidak memverifikasi kepemilikan email.

Lupa password? Jalankan di terminal:

```bash
pnpm auth:reset-password
```

Semua perangkat akan dikeluarkan. Kalau perangkat TOTP atau passkey juga hilang,
tambahkan `--remove-other-methods` untuk menghapus keduanya beserta tautan Google.

Browser hanya berbicara dengan alamat web. Next.js meneruskan `/api/auth` dan
`/api/v1` ke API, sehingga cookie login tetap milik situs yang sama. Kalau API
tidak berjalan di `http://localhost:3001`, isi `IUNO_API_URL` di environment
sebelum `pnpm dev` atau `pnpm build`.

Halaman produk baru harus ditambahkan ke `matcher` di `apps/web/proxy.ts`; test
akan gagal bila terlewat.

## Deployment

Web dan API siap untuk Vercel sebagai dua project. Variabel, langkah rilis, uji asap,
dan rollback ada di [docs/deployment.md](docs/deployment.md). Untuk mencoba semuanya di
komputer sendiri, tanpa layanan luar:

```bash
pnpm release:rehearse
```

## Kunci jurnal dan percakapan

Isi jurnal dan percakapan dengan Assistant dienkripsi dengan
`JOURNAL_ENCRYPTION_KEYS` di `.env`; tanpa itu keduanya tidak aktif. Cara membuat,
menyimpan, dan mengganti kuncinya ada di [docs/journal.md](docs/journal.md).

## Notifikasi ke perangkat

`pnpm push:create-key` membuat kunci pengirimnya dan menyimpannya di `.env` tanpa
menampilkannya; tanpa itu tidak ada yang dikirim ke perangkat. Apa yang dikirim,
jam tenang, dan aturannya ada di [docs/notifications.md](docs/notifications.md).

## Sinyal perilaku

Iuno mencari lima pola di keputusanmu, misalnya membeli setelah harga naik tajam,
lalu memberi jeda atau pengingat di rekomendasi. Aturan, bukti minimum, dan cara
mengoreksinya ada di [docs/behavior.md](docs/behavior.md).

## Tinjauan keputusan

Tanggal tinjau di jurnal dan rekomendasi yang ditunda menjadi tinjauan. Iuno
menilai cara keputusannya dibuat, terpisah dari untung ruginya. Aturannya ada di
[docs/reviews.md](docs/reviews.md).

## Sinkronisasi perangkat

Transaksi dan jurnal bisa diubah tanpa koneksi lalu dikirim belakangan, tepat satu
kali. Cara kerjanya, termasuk kapan pengguna harus memilih, ada di
[docs/sync.md](docs/sync.md).

## Ekspor data

Semua datamu bisa diunduh sebagai ZIP berisi JSON, CSV, dan transaksi yang siap
diimpor lagi. Isi, enkripsi, dan masa berlakunya ada di [docs/export.md](docs/export.md).

## Hapus akun dan masa simpan

Akun dihapus tujuh hari setelah diminta, dan sampai saat itu bisa dibatalkan. Yang
terhapus, yang tersisa, dan berapa lama data lain disimpan ada di
[docs/account-deletion.md](docs/account-deletion.md).

## Tanpa koneksi

`pnpm build` membuat service worker, jadi Iuno tetap terbuka saat koneksi putus.
Transaksi dan jurnal yang dicatat saat itu menunggu di perangkat sampai bisa dikirim.
Yang disimpan di perangkat dan cara versi baru dipasang ada di
[docs/offline.md](docs/offline.md). `pnpm dev` tidak memakainya.

## AI

AI menuliskan penjelasan rekomendasi dan menjawab pertanyaan di
[Assistant](docs/assistant.md); angkanya selalu dihitung Iuno. AI mati sampai key
salah satu penyedia (OpenAI, Anthropic, Google Gemini, atau server yang kompatibel
dengan OpenAI) diisi di `.env`, modelnya lolos evaluasi, dan kamu menyetujuinya.
Cara mengaktifkan, model, dan harganya ada di [docs/ai-providers.md](docs/ai-providers.md); data yang dikirim
dan cara memeriksa jawabannya ada di [docs/ai.md](docs/ai.md).

## Menyiapkan database Supabase

Salin `.env.example` menjadi `.env`, lalu isi connection string dari tombol
**Connect** pada dashboard Supabase. Panduan lengkap dan perintah migrasi ada di
`packages/db/README.md`. Jangan pernah commit `.env` atau mengirim database URL
ke browser.

`pnpm db:create-logins` membuat pengguna database terpisah dengan hak minimum untuk
API dan job. Langkah peralihannya ada di [docs/database-roles.md](docs/database-roles.md).

## Cadangan dan gangguan

`pnpm db:backup` menyimpan seluruh database dalam satu file terenkripsi, dan
`pnpm db:rehearse-restore` membuktikan bahwa file itu bisa dipulihkan. Cara memakainya dan cara
memulihkan ada di [docs/backup.md](docs/backup.md). Langkah untuk gangguan yang paling
mungkin ada di [docs/runbooks](docs/runbooks/README.md).

## Keamanan

Ancaman, mitigasi, test yang membuktikannya, dan risiko yang tersisa ada di
[docs/threat-model.md](docs/threat-model.md). Cara mengganti setiap kunci dan password
ada di [docs/secrets.md](docs/secrets.md).

## Aksesibilitas

Hasil audit WCAG 2.2 AA, yang diperbaiki, dan yang belum diuji ada di
[docs/accessibility-report.md](docs/accessibility-report.md).

## Kecepatan

Cara mengukur Ringkasan, hasilnya, dan batas ukuran JavaScript per halaman ada di
[docs/web-performance.md](docs/web-performance.md). `pnpm build` gagal kalau batasnya terlewati.

`pnpm perf:api` mengukur setiap rute API dengan data lima tahun. Hasilnya, dan apa yang terjadi saat
database, sumber harga, atau AI terganggu, ada di [docs/api-performance.md](docs/api-performance.md).

## Backtest

`pnpm backtest` menguji bobot rekomendasi di pasar buatan, dan `pnpm backtest:recorded` dengan
harga di database. Cara kerja, hasil, dan batas kesimpulannya ada di
[docs/backtest.md](docs/backtest.md). Bobot tidak pernah berganti sendiri.

## Uji end-to-end

`pnpm e2e` membuka Iuno di Chromium dan WebKit, dengan API dan PostgreSQL sungguhan dan AI palsu.
Alur yang diuji, cara menjalankannya, dan cara membaca kegagalannya ada di [docs/e2e.md](docs/e2e.md).

## Pemeriksaan otomatis

GitHub Actions (`.github/workflows/ci.yml`) memeriksa setiap push dan pull
request. Untuk menjalankan pemeriksaan yang sama secara lokal, pakai Node dari
`.nvmrc`, lalu:

```bash
pnpm check
pnpm audit:prod
gitleaks git --redact .
```

Kalau gitleaks menandai nilai contoh di test, persempit pengecualiannya di
`.gitleaks.toml`. Kalau yang ditemukan rahasia sungguhan, cabut dulu di layanannya;
menghapusnya dari kode tidak cukup karena riwayat Git tetap menyimpannya.
