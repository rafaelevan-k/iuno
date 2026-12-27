# Ekspor data

Semua data satu pengguna dalam satu ZIP. Kodenya ada di `apps/api/src/exports`; isi ekspor ditentukan di `packages/db/src/user-data.ts`.

## Alur

| Endpoint | Fungsi |
|---|---|
| `POST /v1/privacy/export` | Meminta ekspor. Login-nya paling lama 10 menit yang lalu |
| `GET /v1/privacy/export` | Keadaan ekspor terakhir: `queued`, `ready`, `failed`, atau `expired` |
| `GET /v1/privacy/export/{id}/download` | Mengunduh ZIP-nya |

- Halamannya `/settings/privacy`. Kalau login-nya sudah lama, halaman itu mengantar masuk lagi lalu kembali. Masuk lagi berarti sesi baru, jadi ekspor yang sudah jadi ikut hilang.
- File dibuat oleh job `create_data_export`. Meminta lagi selama job belum selesai memberi ekspor yang sama; sesudahnya, ekspor baru menggantikan yang lama.
- **Hanya sesi yang meminta** yang bisa melihat dan mengunduhnya. Sesi lain milik pengguna yang sama tidak bisa. Keluar dari akun langsung menghapus filenya.
- File bisa diunduh selama 24 jam setelah jadi. Catatan bahwa ekspor pernah dibuat dihapus sesuai [masa simpan](settings.md#masa-simpan) `exports`.

## Isi ZIP

| File | Isi |
|---|---|
| `BACA-SAYA.txt` | Penjelasan isi dan cara mengimpornya lagi |
| `iuno-ekspor.json` | Semua data, sesuai `DataExportFileSchema` |
| `csv/<tabel>.csv` | Data yang sama, satu file per tabel |
| `impor/transaksi.csv` | Transaksi yang berlaku, dalam format [impor](import.md) |

- `schemaVersion` naik kalau sebuah isian berganti nama atau arti. Isian yang hanya bertambah tidak menaikkannya.
- Jurnal, percakapan Assistant, pelajaran dari tinjauan, dan isi perubahan dari perangkat ditulis terbaca. Kalau kuncinya tidak ada, ekspornya gagal, bukan berisi teks yang tidak bisa dibuka.
- Katalog instrumen, aksi korporasi, dan indikator ikut, karena transaksi merujuk ke sana. Harga ikut kalau diketik atau diimpor sendiri; harga dari penyedia tidak.
- Yang tidak ikut beserta alasannya ada di `LEFT_OUT`: rahasia untuk masuk dan catatan kerja server. Kolom rahasia di tabel lain disebut di `except`.

**Menambah tabel atau kolom.** Kolom baru ikut dengan sendirinya. Tabel baru harus masuk `EXPORTED` atau `LEFT_OUT`; test membandingkan keduanya dengan tabel di database dan gagal kalau ada yang terlewat. Isian terenkripsi yang baru juga perlu dibuka di `createOpener`. Tabel yang sama perlu ikut [hapus akun](account-deletion.md#fungsi-penghapusnya).

## Mengimpor lagi

Pilih format tanggal `DD/MM/YYYY` dan format angka Indonesia. Kolomnya dikenali sendiri.

- Transaksi yang dibatalkan tidak ikut. Tautan ke tujuan dan rekomendasi tidak ikut impor, begitu juga unit dan harga pada dividen; semuanya ada di JSON.
- Kolom Referensi berisi ID transaksi kalau referensinya kosong atau sudah dipakai, supaya dua transaksi yang persis sama tidak dianggap duplikat. Mengimpor ke akun asalnya tetap dikenali sebagai duplikat.
- Lebih dari 5.000 transaksi atau 2 MB dipecah menjadi beberapa file. Impor mulai dari nomor 1.
- Di Iuno lain yang katalognya kosong, penjualan setelah stock split ditolak sampai split-nya dicatat. Impor, catat aksi korporasinya, lalu impor file yang sama lagi.

## Rumus di dalam CSV

Lembar kerja menjalankan isian yang diawali `=`, `+`, `-`, `@`, tab, atau baris baru sebagai rumus, padahal isinya bisa berasal dari file orang lain. Isian seperti itu diberi satu tanda petik (`'`) di depan, kecuali angka biasa. Impor membuang petik itu lagi, jadi teksnya kembali seperti semula.

## Penyimpanan

ZIP disimpan di PostgreSQL, di `data_exports` dan `data_export_parts`. Tidak perlu layanan penyimpanan lain, dan tetap bekerja di Vercel, yang tidak punya disk tetap.

- File dipecah per 1 MB. Setiap bagian dienkripsi AES-256-GCM dengan [kunci jurnal](journal.md#enkripsi) dan terikat pada pengguna, ekspor, dan urutannya.
- Unduhan dikirim bagian demi bagian, karena Vercel membatasi jawaban yang tidak dialirkan sampai 4,5 MB. Kalau terputus di tengah jalan, browser tahu dari ukurannya.
- Tanpa `JOURNAL_ENCRYPTION_KEYS`, permintaan ekspor dijawab 503.
- ZIP yang sudah diunduh tidak terkunci. Menyimpannya dengan aman menjadi urusan pengguna, dan `BACA-SAYA.txt` mengatakannya.
