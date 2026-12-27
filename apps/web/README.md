# Iuno web

Antarmuka Iuno: Next.js 16 (App Router), React 19, dan TypeScript, dipasang sebagai PWA. Semua datanya berasal dari
API di `apps/api`; tidak ada data contoh di dalam aplikasi, kecuali contoh yang disebut contoh di halaman depan.

## Menjalankan

Dari root repository, dengan `.env` yang sudah diisi (lihat [README utama](../../README.md)):

```bash
pnpm dev:api   # API di http://localhost:3001
pnpm dev       # web di http://localhost:3000
```

Browser hanya berbicara dengan alamat web, yang meneruskan `/api/auth` dan `/api/v1` ke API. Kalau alamat API-nya
lain, isi `IUNO_API_URL`. Service worker hanya ada setelah `pnpm build`, tidak di `pnpm dev`.

## Susunan

```text
app/                # Alamat dan layout. Halamannya sendiri ada di features/
  (product)/        # Halaman setelah masuk, dengan menu samping dan bilah atas
  onboarding/       # Enam langkah sebelum Ringkasan terbuka
components/
  ui/               # Komponen dasar: tombol, isian, dialog
  data/             # Uang, persen, tanggal, dan status harga
  states/           # Memuat, kosong, dan gagal
  app-shell/        # Menu, bilah atas, notifikasi
features/           # Satu folder per bagian produk, dengan test di sebelahnya
lib/
  api/              # Permintaan ke API; setiap jawaban diperiksa dengan @iuno/contracts
  queries/          # Cache dan perubahan data (TanStack Query)
  offline/          # Salinan dan antrean terenkripsi di IndexedDB
service-worker/     # Membuka aplikasi tanpa koneksi, mengirim antrean, menerima notifikasi
scripts/            # Bagian dari build: batas ukuran, CSP, dan service worker
test/               # Jawaban API tiruan (MSW) yang bentuknya diperiksa dengan kontrak
proxy.ts            # Mengarahkan yang belum masuk ke halaman login
```

## Aturan

- Next.js di sini lebih baru dari yang biasa ditemui. Baca panduannya di `node_modules/next/dist/docs/` dulu
  ([AGENTS.md](AGENTS.md)).
- Tampilan mengikuti [docs/design.md](../../docs/design.md). Warna, ukuran, dan jarak hanya ada di `app/globals.css`.
- Setiap halaman punya keadaan memuat, kosong, gagal, dan berhasil, bisa dipakai dengan keyboard, dan muat di 320 px.
- Data yang tidak ada ditulis tidak ada, bukan 0.
- Halaman baru ditambahkan ke `matcher` di `proxy.ts`, ke `app/accessibility.test.tsx`, dan ke `apps/e2e/tests/pages.spec.ts`.

## Memeriksa

```bash
pnpm --filter @iuno/web lint
pnpm --filter @iuno/web typecheck
pnpm --filter @iuno/web test
pnpm --filter @iuno/web build   # gagal kalau JavaScript sebuah halaman terlalu besar
pnpm e2e                        # di browser, dengan API dan database sungguhan
```

Lebih lanjut: [tanpa koneksi](../../docs/offline.md), [sinkronisasi](../../docs/sync.md),
[kecepatan](../../docs/web-performance.md), [aksesibilitas](../../docs/accessibility-report.md), dan
[uji end-to-end](../../docs/e2e.md).
