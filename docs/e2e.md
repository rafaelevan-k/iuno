# Uji end-to-end

`apps/e2e` memakai Iuno seperti orang memakainya: dari browser, lewat web dan API, sampai database. Tidak ada
permintaan yang ditiru. Yang palsu hanya model AI, jadi tidak ada data yang keluar dan tidak ada biaya.

## Menjalankan

Pakai Node dari `.nvmrc`. Browsernya cukup dipasang sekali:

```bash
pnpm --filter @iuno/e2e exec playwright install --with-deps chromium webkit
pnpm e2e
```

`pnpm e2e` membangun web, API, dan paketnya dulu. Port 3000 dan 3001 harus kosong, dan
`IUNO_API_URL` tidak diisi. API-nya tidak membaca `.env`, jadi test ini tidak bisa menyentuh database atau layanan
sungguhan.

```bash
pnpm e2e offline                  # hanya berkas ini
pnpm e2e --project iphone         # hanya satu perangkat
pnpm e2e --repeat-each 5 offline  # mencari test yang kadang gagal
```

## Yang disiapkan untuk setiap test

- PostgreSQL 17 sementara dengan semua migration. Setiap test mendapat salinan database yang masih kosong.
- API dalam proses sendiri, dengan role `iuno_api` dan `iuno_worker`, serta job yang benar-benar berjalan.
- Web hasil `next build`, termasuk service worker dan CSP.
- Tiga perangkat: layar 1440 × 900 dan Pixel 7 di Chromium, iPhone 15 di WebKit. Zona waktunya New York, supaya test gagal
  kalau sebuah tanggal dihitung menurut browser, bukan menurut Jakarta.

## Yang diuji

| Berkas | Alur |
|---|---|
| `main-flow.spec.ts` | Daftar, onboarding, impor CSV, isi harga, rekomendasi, keputusan, catat pembelian, jurnal, tinjauan. Lalu jalan tersingkat: tanpa impor dan tanpa AI, dari katalog kosong sampai keputusan pertama |
| `offline.spec.ts` | Catat tanpa koneksi, tutup, buka lagi, sambung, terkirim sekali; dan konflik dengan perangkat lain |
| `failures.spec.ts` | AI mati, harga kedaluwarsa, budget AI habis, sesi habis saat menyimpan |
| `account.spec.ts` | Unduh ekspor dan periksa isinya; minta hapus akun, batalkan, minta lagi, lalu benar-benar terhapus |
| `pages.spec.ts` | Setiap halaman dibuka langsung dari alamatnya, dan setiap tautan di dalamnya diikuti sampai tidak ada yang baru |

Setiap test juga gagal kalau halamannya melempar galat, HTML dari server tidak cocok dengan React, atau CSP dilanggar.

## Kalau ada yang gagal

Laporannya ada di `apps/e2e/playwright-report`, dengan trace dan screenshot untuk test yang gagal:

```bash
pnpm --filter @iuno/e2e exec playwright show-report
```

Di GitHub Actions, unduh `playwright-report` dari halaman run-nya (disimpan 7 hari). Isinya hanya data contoh.

Test tidak pernah dicoba ulang otomatis. Test yang kadang gagal punya sebab; selama ini sebabnya bug di Iuno. Cari dengan
`--repeat-each`, jangan menambah `retries` atau jeda.

## Menambah test

- Cari elemen lewat peran dan namanya, seperti orang menemukannya. Jangan lewat kelas CSS.
- Tunggu sesuatu yang terlihat, bukan waktu.
- `createAccount` menyiapkan akun yang sudah selesai onboarding lewat API. Lewati layar hanya untuk yang tidak sedang diuji.
- `iuno.tell({ modelFailsWith: "unavailable" })` mematikan model saat API berjalan. `iuno.database` membuka databasenya
  langsung, untuk memeriksa yang tersimpan atau hal yang tidak bisa dilakukan dari browser, seperti memajukan waktu.
- Halaman baru ditambahkan ke daftar di `pages.spec.ts`.

## Batasnya

- WebKit di Linux bukan Safari di iPhone, dan Pixel 7 di sini hanya ukuran layar serta sentuhannya. Memasang ke layar utama,
  notifikasi sistem, dan pengiriman di latar belakang tetap perlu dicoba di ponsel sungguhan.
- Jawaban AI palsu selalu patuh pada data. Mutu jawaban model sungguhan diuji `pnpm ai:eval:live`.
- Login dengan Google dan passkey tidak ikut diuji.
