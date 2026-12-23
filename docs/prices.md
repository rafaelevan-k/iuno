# Harga dan NAB

Semua harga masuk lewat satu jalur: penyedia data membacanya, `PriceService` memeriksanya, lalu disimpan di `market_snapshots`. Kode: `packages/data-adapters`, `packages/domain/src/prices`, `apps/api/src/prices`, dan `packages/db/src/repositories/prices.ts`.

Batas di halaman ini keputusan untuk Iuno, bukan standar pasar, dan belum ditinjau ahli keuangan.

## Satu harga untuk satu hari

Harga penutupan atau NAB berlaku untuk satu tanggal di Jakarta dan disimpan sebagai awal hari itu (00.00 WIB). Jam di dalam file CSV diabaikan.

Harga yang tersimpan tidak pernah diubah atau dihapus; database menolaknya.

- Harga lain untuk tanggal yang sama menjadi **versi baru**. Yang terakhir diterima yang dipakai, dan yang lama tetap ada (`GET /v1/instruments/:id/prices?versions=all`).
- Harga yang sama persis tidak disimpan lagi.

## Pemeriksaan sebelum disimpan

Ditolak: tanggal yang belum terjadi, harga kosong atau nol, dan instrumen yang belum ada di katalog.

Diberi peringatan, dan baru disimpan setelah dikonfirmasi:

| Alasan | Kapan |
|---|---|
| `unusual_change` | Selisihnya dari harga terdekat sebelumnya melebihi batas di bawah |
| `weekend` | Harga saham untuk Sabtu atau Minggu |

| Kelas aset | Batas perubahan per 30 hari | Kedaluwarsa setelah |
|---|---|---|
| Reksa dana pasar uang | 2% | 5 hari |
| Reksa dana pendapatan tetap | 5% | 5 hari |
| Reksa dana saham | 15% | 5 hari |
| Obligasi pemerintah | 10% | 14 hari |
| Obligasi korporasi | 10% | 30 hari |
| Saham | 35% | 5 hari |

Batas perubahan bertambah sebesar nilai yang sama untuk setiap 30 hari jarak antara kedua tanggal. Pembandingnya harga tersimpan terdekat sebelum tanggal itu, lalu yang terdekat sesudahnya, lalu harga transaksimu sendiri. Di dalam satu file, harga yang mencurigakan tidak dipakai untuk menilai baris berikutnya.

Kedua harga dibandingkan dalam unit yang sama, jadi stock split yang [sudah dicatat](corporate-actions.md) tidak dianggap perubahan. Belum ada pemeriksaan hari libur bursa.

## Kedaluwarsa dihitung saat dibaca

`stale` tidak disimpan, karena bergantung pada waktu bertanya. Harga yang dulu segar tetap `valid` di ringkasan untuk tanggal lampau (`asOf`). Harga kedaluwarsa tetap dipakai untuk menilai portofolio, tetapi ditandai.

Batas hari bisa diganti per kelas aset dengan `PRICE_MAX_AGE_DAYS`, misalnya `equity=3,corporate_bond=45`.

## Impor CSV

`POST /v1/imports/prices/preview` memeriksa file tanpa menyimpan apa pun, juga tidak menyimpan filenya. `POST /v1/imports/prices/commit` menerima file yang sama lagi, memeriksanya ulang, lalu menyimpan semua baris yang dipilih dalam satu transaksi database. Baris dengan peringatan hanya ikut kalau nomornya ada di `acceptRows`.

File tanpa kolom kode atau nama bisa diimpor untuk satu instrumen lewat `instrumentId`. Instrumen baru tidak dibuat dari file harga.

Impor harga tidak bisa ditarik kembali sekaligus seperti impor transaksi. Harga yang salah dikoreksi dengan versi baru.

## Menambah penyedia data

1. Terapkan `PriceProvider`: `fetch` mengambil data mentah dan boleh gagal; `normalize` tidak menyentuh jaringan dan menjelaskan setiap nilai yang tidak bisa dibaca.
2. Jalankan `describePriceProvider` dari `packages/data-adapters/src/testing/contract.ts` dengan contoh respons yang direkam. Semua penyedia lulus test yang sama.
3. Naikkan `normalizationVersion` setiap kali cara membacanya berubah. Data mentahnya tersimpan bersama harga, jadi hasil lama bisa ditelusuri.

Untuk sumber yang diambil otomatis, ikuti juga [data-sources.md](data-sources.md).
