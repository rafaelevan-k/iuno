# Nilai harian dan kinerja portofolio

Dokumen ini menjelaskan cara `GET /v1/portfolio/performance` dihitung dan apa yang disimpan setiap hari. Rumusnya ada di `packages/domain/src/analytics` dan penilaian hariannya di `apps/api/src/portfolio/daily-values.ts`. Ambang minimum di bawah adalah keputusan produk Iuno dan belum ditinjau ahli keuangan.

## Nilai satu hari

Setiap hari dinilai pada **akhir hari WIB** dengan cara yang sama persis seperti [ringkasan portofolio](portfolio.md) untuk waktu itu. Hari ini dinilai pada saat diminta.

Harga yang dipakai adalah harga terakhir yang tanggalnya tidak melewati hari itu. `priceCoverage` memberi tahu seberapa bisa dipercaya nilainya:

| Status | Arti |
|---|---|
| `complete` | Semua kepemilikan punya harga tercatat yang belum kedaluwarsa. Hari yang isinya hanya kas juga termasuk |
| `partial` | Sebagian kepemilikan memakai harga kedaluwarsa atau harga transaksi terakhir |
| `none` | Tidak ada satu pun yang punya harga terkini |

Harga transaksi terakhir **tidak** dihitung sebagai harga pasar, karena hanya menunjukkan berapa yang dibayar.

## Setoran yang belum dicatat

Kas yang dibelanjakan pasti pernah disetor. Kalau saldo jatuh di bawah nol, kekurangannya dianggap **setoran di hari itu**. Tanpa anggapan ini, membeli saham tanpa mencatat setorannya terlihat seperti portofolio bernilai nol.

Setoran yang dicatat dengan tanggal belakangan melunasi anggapan itu dulu, jadi uang yang sama tidak terhitung dua kali. Sisa yang belum terjelaskan ada di `assumedDeposits`. Selama angkanya bukan 0, `closingValue` lebih besar dari nilai di halaman ringkasan sebanyak itu, dan halaman yang menampilkannya wajib menjelaskannya.

## Return tanpa pengaruh setoran

Return dihitung **time-weighted** per hari, lalu dirangkai:

```
return hari itu = (nilai akhir hari + penarikan) / (nilai kemarin + setoran) − 1
```

- Setoran dianggap bekerja sejak awal hari dan penarikan keluar di akhir hari. Setoran besar tidak pernah terbaca sebagai keuntungan, dan menjual semuanya tetap menghitung hasil hari terakhirnya.
- Hari tanpa uang tidak punya return. Perhitungan menunggu, lalu lanjut saat ada setoran lagi.
- Biaya dan pajak mengurangi return; dividen dan kupon menambahnya.
- `gain` adalah untung atau rugi dalam Rupiah: perubahan nilai dikurangi setoran bersih di periode itu.

Periode `1m`, `3m`, `6m`, dan `1y` dibandingkan dengan **akhir hari** pada tanggal yang sama beberapa bulan sebelumnya. Kalau portofolionya lebih muda, perbandingannya mulai dari hari pertama.

## Ukuran lain

| Ukuran | Cara hitung | Kosong kalau |
|---|---|---|
| `annualizedReturnPercent` | Return dirata-ratakan per tahun (365,2425 hari) | Uangnya bekerja kurang dari 365 hari |
| `dailyVolatilityPercent` | Simpangan baku sampel return hari kerja. Perubahan di akhir pekan masuk ke Senin | Kurang dari 20 hari kerja |
| `annualizedVolatilityPercent` | Volatilitas harian × √261. Hari libur ikut dihitung sebagai hari tanpa perubahan | Kurang dari 365 hari |
| `maxDrawdown` | Penurunan terdalam dari puncak, tanpa pengaruh setoran dan penarikan | Tidak pernah ada uang |

Kalau harga jarang dicatat, volatilitas terlihat lebih kecil dari yang sebenarnya. Tampilkan bersama `priceCoverage`.

Periode lebih dari 367 hari ditampilkan satu titik per minggu. Semua ukuran tetap dihitung dari setiap hari, dan status harga sebuah titik mencakup semua hari sejak titik sebelumnya.

## Yang disimpan setiap hari

Job `record_portfolio_values` berjalan sekali sehari setelah pergantian hari WIB, atau saat API pertama menyala hari itu. Job ini menilai **setiap hari sejak transaksi pertama** sampai kemarin, lalu menyimpan yang belum ada atau yang berubah di `holding_snapshots` dan `holding_snapshot_positions`.

- **Tidak ada duplikat.** `fingerprint` merangkum seluruh isi satu hari. Kalau sama, tidak ada yang ditulis.
- **Koreksi menambah versi.** Transaksi, harga, atau aksi korporasi yang berubah membuat versi baru untuk hari-hari yang terpengaruh. Versi lama tidak bisa diubah, dan yang berlaku adalah versi tertinggi.
- **`formula_version`** harus dinaikkan kalau cara menilai berubah. Semua hari lalu mendapat versi baru.
- Yang disimpan adalah angka ledger apa adanya. Kas boleh minus; anggapan setoran di atas hanya dipakai saat menghitung kinerja.

Grafik dihitung langsung dari ledger, bukan dari tabel ini, supaya koreksi langsung terlihat tanpa menunggu job. Tabel ini adalah catatan tetap yang dirujuk fakta dan rekomendasi.
