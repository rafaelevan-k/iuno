# Tinjauan keputusan

Tinjauan mengajakmu menengok lagi keputusan lama: bagaimana keputusan itu dibuat, dan terpisah dari itu, apa hasilnya. Untung tidak membuktikan keputusannya baik, dan rugi tidak membuktikan keputusannya buruk.

API-nya di `/v1/outcome-reviews`, kodenya di `apps/api/src/reviews` dan `packages/domain/src/reviews`. Test memastikan angka di halaman ini sama dengan kodenya. Angka-angka itu adalah keputusan produk Iuno dan belum ditinjau ahli keuangan.

## Jadwalnya

Tinjauan muncul dari tanggal yang kamu pilih sendiri:

- **`reviewOn` di [jurnal](journal.md).** Tinjauannya mengikuti entri itu. Kalau tanggalnya diubah, tinjauannya ikut pindah. Kalau tanggalnya dikosongkan atau entrinya dihapus, tinjauan yang belum diisi hilang.
- **Rekomendasi yang kamu tunda.** Memutuskan lagi tentang rekomendasi itu menutup tinjauan yang belum diisi.

Setiap hari Iuno memberi satu notifikasi untuk semua tinjauan yang baru jatuh tempo. Isi jurnal tidak pernah dikutip di sana, karena notifikasi tidak dienkripsi.

## Nilai proses

Yang dinilai hanya hal yang bisa kamu kendalikan. Semuanya memakai catatan yang berlaku pada hari transaksinya, bukan yang sekarang.

| Pemeriksaan | Terpenuhi kalau |
|---|---|
| `budget` | Uang baru di bulan pembelian, sampai hari pembelian itu, paling banyak 110% budgetmu waktu itu |
| `risk` | Tingkat risiko setiap instrumen yang dibeli tidak melebihi batasmu waktu itu |
| `thesis` | Alasannya tertulis paling lambat 3 hari setelah transaksi, di jurnal atau saat menerima rekomendasinya |
| `pause` | Rekomendasinya diterima setelah [jeda pertimbangan](behavior.md) selesai |
| `triggers` | Kamu menjawab bahwa hal yang bisa membatalkan alasanmu sudah diperiksa |

- **Uang baru** adalah setoran dikurangi penarikan. Pembelian tanpa setoran yang tercatat juga dihitung sebagai uang baru.
- **`not_applicable`** berarti pemeriksaan itu tidak berlaku, misalnya budget untuk penjualan.
- **`unknown`** berarti datanya belum tercatat waktu itu, misalnya transaksi sebelum kamu mengisi kondisi keuangan. Ini tidak menurunkan nilai.
- **Nilainya** adalah bagian yang terpenuhi dari yang bisa dinilai: `high` mulai 80%, `medium` mulai 50%, dan `low` di bawahnya. Tanpa paling sedikit 2 pemeriksaan yang bisa dinilai, tidak ada nilai.

Transaksi yang termasuk keputusannya adalah transaksi yang ditautkan ke entri jurnal atau rekomendasinya. Untuk entri yang hanya ditautkan ke instrumen, yang dihitung adalah transaksi instrumen itu dalam 3 hari sebelum atau sesudah entrinya ditulis.

## Hasilnya

Hasil tampil per transaksi di `outcomes` dan tidak pernah memengaruhi nilai proses.

- **Pembelian:** perubahan harga sejak harga yang kamu bayar, tanpa pendapatan, biaya, dan pajak. Harganya disesuaikan dengan stock split.
- **Penjualan:** hasil bersih setelah biaya dan pajak, dibandingkan dengan modal unit yang dijual.
- **Benchmark** instrumennya dihitung untuk periode yang sama. Kalau harganya tidak ada, nilainya `null`.
- **`isShortPeriod`** menandai periode di bawah 12 bulan, atau di bawah jangka waktu minimum instrumennya kalau itu lebih lama. Angka seperti ini lebih menunjukkan naik turunnya harga.

Iuno sengaja tidak menghitung "untung yang terlewat" dari rekomendasi yang ditunda atau unit yang sudah dijual.

## Mengisi dan menunda

- **Isi** (`PUT …/completion`): apakah alasanmu masih berlaku (`holds`, `changed`, `broken`), apakah pemicu pembatalannya sudah diperiksa, pelajarannya, dan tanggal tinjauan berikutnya kalau perlu. Tanggal itu juga dicatat di entri jurnalnya; tanpa tanggal, tanggal tinjau entri itu dikosongkan.
- **Mengubah jawaban** bisa kapan saja. Proses dan hasil yang sudah dihitung saat pertama kali diisi tidak berubah, kecuali jawabanmu tentang pemicu.
- **Tunda** (`PUT …/due-date`): hanya ke tanggal setelah hari ini, dan hanya selama belum diisi. Setelahnya API menjawab 409 `REVIEW_CONFLICT`.
- **Pelajaran** dienkripsi dengan [kunci jurnal](journal.md#enkripsi). Tanpa kunci, tinjauan tetap bisa dibuka dan diisi, tetapi tanpa alasan dan pelajaran.

## Di web

Tab Tinjauan ada di `/behavior?tab=reviews`: yang menunggu, ringkasan kualitas proses, dan yang sudah diisi. Satu tinjauan ada di `/behavior/reviews/:id`. Kodenya di `apps/web/features/reviews`.

- **Hasil tidak ikut di daftar.** Untung dan rugi hanya tampil di halaman satu tinjauan, setelah prosesnya, tanpa warna hijau atau merah.
- **Tinjauan boleh diisi lebih awal** dari tanggalnya.
- **Kalau tinjauan diubah dari tempat lain,** isianmu tidak hilang. Menyimpan lagi menggantinya.
- **Pelajaran yang belum bisa dibuka** karena kuncinya tidak ada juga tidak bisa diganti, supaya tidak terhapus tanpa sengaja.

## Ringkasan

`GET /v1/outcome-reviews/summary` merangkum tinjauan yang diisi dalam 365 hari terakhir: jumlah yang terbuka dan jatuh tempo, berapa kali setiap pemeriksaan terpenuhi, dan nilai proses keseluruhan. Nilai keseluruhan baru ada setelah 3 tinjauan punya nilai. Return tidak ada di ringkasan ini.
