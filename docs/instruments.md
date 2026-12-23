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

## Membandingkan instrumen

`GET /v1/instruments/compare?ids=a,b` dan halaman `/explore/compare?ids=a,b` menaruh 2 sampai 4 instrumen berdampingan, dengan urutan sesuai alamatnya. Tidak ada peringkat, warna, atau label yang menandai salah satu lebih baik.

**Yang ditolak:** kelas aset yang berbeda, termasuk obligasi negara dengan obligasi korporasi. Angkanya berarti hal yang berbeda, jadi tidak ada tabel.

**Yang diperingatkan, tetapi tetap ditampilkan:**

| Kode | Kapan muncul |
|---|---|
| `category`, `benchmark` | Kategori (sektor untuk saham) atau tolok ukurnya berbeda. Tidak berlaku untuk reksa dana pasar uang dan obligasi |
| `horizon` | Jangka waktu terpanjang lebih dari 2 kali yang terpendek **dan** selisihnya lebih dari 12 bulan. Untuk obligasi, yang dibandingkan adalah sisa waktu sampai jatuh tempo |
| `unknown` | Data untuk pemeriksaan di atas belum diisi, jadi kesepadanannya belum bisa dipastikan |
| `price_dates` | Harga terakhirnya tidak di tanggal yang sama |
| `not_found`, `merged` | Instrumen di tautan sudah tidak ada, atau dua di antaranya sudah digabung |

**Rentang waktu disamakan.** Semua metrik berakhir di hari terakhir yang harganya dimiliki semua instrumen (`pricesThrough`). Harga yang lebih baru diabaikan. Instrumen tanpa harga sama sekali tidak ikut menentukan tanggal itu.

Batas 2 kali dan 12 bulan adalah keputusan Iuno, bukan standar industri, dan belum ditinjau ahli keuangan.
