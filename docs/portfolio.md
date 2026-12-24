# Ringkasan portofolio

Dokumen ini menjelaskan cara angka di `/v1/portfolio/summary` dan daftar transaksi dihitung. Sumbernya ada di `packages/domain/src/portfolio` dan `apps/api/src/portfolio/service.ts`. Perkembangan nilainya dari hari ke hari ada di [kinerja portofolio](performance.md). Cara menggabungkan target alokasi adalah keputusan produk Iuno, bukan standar regulator, dan belum ditinjau ahli keuangan.

## Yang dihitung

- Ringkasan selalu memakai **seluruh transaksi aktif**. Transaksi yang dibatalkan tidak dihitung.
- Transaksi di waktu yang sama dianggap **beli dulu, baru jual**, karena jamnya sering hanya diketahui sampai menit atau hari.
- Tanpa harga pasar yang bisa dipakai, harga dari transaksi terakhir dipakai dan ditandai `unavailable`. `priceAsOf` selalu waktu harga yang dipakai, dan `priceSource` kosong kalau harganya dari transaksi.

- Stock split dan aksi sejenis mengubah jumlah unit tanpa mengubah modal; lihat [aksi korporasi](corporate-actions.md).

## Pendapatan, biaya, dan pajak

- **Dividen dan kupon** dihitung sebelum biaya dan pajak. Biaya dan pajaknya masuk ke totalnya masing-masing.
- **Biaya dan pajak** mencakup yang menempel di transaksi beli, jual, dividen, dan kupon, ditambah transaksi biaya atau pajak yang berdiri sendiri.
- Biaya dan pajak pembelian juga sudah termasuk di modal, dan biaya dan pajak penjualan sudah mengurangi laba terealisasi. Jangan mengurangkannya lagi dari laba.
- Biaya yang diisi pada setoran atau penarikan kas tidak memengaruhi kas, jadi tidak ikut dihitung. Catat sebagai transaksi biaya tersendiri.
- Instrumen yang sudah terjual habis tetap ada di rincian per instrumen. Biaya tanpa instrumen hanya masuk ke total.

## Kas belum lengkap

Kas tidak mungkin dibelanjakan kalau tidak pernah ada, jadi saldo di bawah nol berarti ada setoran yang belum dicatat. `cashIncomplete` berisi:

- `missingAmount`: setoran paling sedikit yang membuat saldo tidak pernah minus.
- `since`: hari pertama saldonya minus. Setoran dengan tanggal itu atau sebelumnya menutup kekurangannya.

Yang diperiksa adalah saldo di **akhir setiap hari (WIB)** sejak transaksi pertama, bukan hanya saldo sekarang. Hasil jual yang datang belakangan bisa membuat saldo sekarang positif padahal totalnya tetap terlalu rendah. Selama `cashIncomplete` ada isinya, halaman yang menampilkan kas atau nilai portofolio wajib menampilkan peringatannya.

## Selisih terhadap target alokasi

- **Target gabungan** adalah rata-rata target alokasi semua tujuan **aktif**, ditimbang menurut nominal targetnya. Tujuan Rp30 juta berpengaruh tiga kali tujuan Rp10 juta.
- **Selisih** adalah porsi sekarang dikurangi target, dalam poin persentase. Positif berarti lebih banyak dari target. Nilai Rupiahnya ikut dihitung.
- Kas minus dihitung nol, karena itu kekurangan catatan, bukan sesuatu yang dimiliki.
- Hasilnya kosong kalau belum ada tujuan aktif atau belum ada nilai yang bisa dibandingkan.

**Batas wajarnya 5 poin persentase** (`limitPercent`). Kalau selisih terbesar melewatinya, `isOverLimit` bernilai benar dan Dashboard memintamu melihatnya; tepat 5 masih wajar. Angka ini keputusan Iuno: cukup longgar supaya naik turun harga sehari-hari tidak memicu peringatan. Belum ada pengaturan untuk mengubahnya.

Nominal target dipakai karena selalu ada dan tidak berubah setiap kali transaksi dicatat. Kekurangannya, tujuan besar yang masih jauh ikut menentukan target hari ini, walaupun dananya baru sedikit. Selisih ini jadi gambaran umum, bukan perintah untuk membeli atau menjual.

## Setoran per bulan

`/v1/portfolio/contributions` menjumlahkan setoran kas tiap bulan kalender (WIB) untuk 12 bulan terakhir, termasuk bulan berjalan.

- **Hanya setoran kas** yang dihitung. Pembelian memakai uang yang sudah disetor, dan penarikan tidak menghapus setoran yang pernah ada.
- **`streak`** adalah jumlah bulan berturut-turut yang ada setorannya, berapa pun nominalnya. Bulan berjalan belum selesai, jadi belum menyetor bulan ini tidak memutusnya.
- **`firstMonth`** adalah bulan setoran pertama, juga kalau sudah lebih dari 12 bulan lalu.

## Kondisi di masa lampau

`asOf` menghitung ringkasan dari transaksi dan harga **sampai waktu itu**, memakai catatan yang berlaku sekarang. Transaksi yang dikoreksi atau dibatalkan belakangan ikut mengubah hasilnya. Selisih target dikosongkan, karena tujuan hanya menyimpan target yang berlaku sekarang.

## Daftar transaksi

Urutannya waktu transaksi, lalu ID, dari yang terbaru. Halaman berikutnya dimulai tepat setelah transaksi terakhir yang sudah tampil, jadi transaksi baru tidak membuat ada yang terlewat atau muncul dua kali. `from` dan `to` adalah tanggal WIB dan keduanya ikut dihitung.
