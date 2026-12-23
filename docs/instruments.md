# Katalog instrumen

Satu katalog dipakai bersama oleh semua akun. Kode: `apps/api/src/instruments`, `packages/db/src/repositories/instruments.ts`, dan `packages/domain/src/instruments`.

## Yang belum diketahui tetap kosong

Data instrumen (minimum pembelian, lot, biaya, tingkat risiko, jangka waktu, likuiditas, kategori, benchmark, serta kupon, jadwal kupon, pokok per unit, jatuh tempo, dan rating untuk obligasi) hanya dihitung kalau ada **sumber** dan **tanggal pemeriksaan**. Tanpa keduanya, API mengembalikan `null`, bukan 0.

Instrumen yang tercatat lewat transaksi atau CSV selalu mulai sebagai `unverified`. Baris lama yang terlanjur berisi minimum 0 dan lot 1 diperlakukan sama: nilainya tidak dipakai sampai ada yang memeriksanya.

| Status | Artinya |
|---|---|
| `unverified` | Belum ada data yang diperiksa |
| `partial` | Ada sumbernya, tetapi masih ada data wajib yang kosong (`metadata.missing`) |
| `complete` | Semua data wajib untuk kelas asetnya terisi |

Data wajib: minimum, lot, biaya, tingkat risiko, jangka waktu minimum, dan likuiditas. Ditambah benchmark untuk reksa dana pendapatan tetap dan saham, kategori untuk saham, kupon, jadwal kupon, pokok per unit, dan jatuh tempo untuk obligasi, serta rating untuk obligasi korporasi.

Pokok per unit harus memakai satuan yang sama dengan harganya, karena yield dihitung dari perbandingan keduanya ([formulas.md](formulas.md)).

## Minimum pembelian

`minimumPurchase` adalah uang paling sedikit untuk satu pembelian sebelum biaya: nilai terbesar antara minimum pesanan dan harga satu lot. Untuk saham, nilainya `null` kalau harganya belum ada, karena satu lot tidak bisa dihitung.

Filter batas (`maxMinimumPurchase`, `maxRiskLevel`, `horizonMonths`) tidak pernah menampilkan instrumen yang nilainya belum diketahui. Pengurutan menaruhnya di akhir.

## Menggabungkan instrumen ganda

`POST /v1/instruments/:id/merge` memindahkan semua transaksi (termasuk yang dibatalkan), daftar larangan, dan isi watchlist ke instrumen tujuan dalam satu transaksi database. Total portofolio tidak berubah.

- Kelas aset dan mata uang keduanya harus sama.
- Ditolak kalau instrumennya juga dipakai akun lain.
- Instrumen ganda hilang dari katalog dan **tidak bisa dikembalikan**. Barisnya tetap ada dan menunjuk ke penggantinya, karena snapshot dan rekomendasi lama tidak boleh berubah.
- Harga yang tercatat untuk instrumen ganda ikut dihitung sebagai harga penggantinya.
