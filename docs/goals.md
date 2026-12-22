# Tujuan finansial

Dokumen ini menjelaskan cara angka pada tujuan dihitung. Sumbernya ada di `packages/domain/src/goals`, dan test memastikan tabel di bawah sama dengan kodenya. Tabel dan ambangnya adalah keputusan produk Iuno, bukan standar regulator, dan belum ditinjau ahli keuangan.

## Dana terkumpul

Dana terkumpul dihitung dari transaksi yang ditautkan ke tujuan: **kas tujuan ditambah modal unit yang masih dimiliki.**

- Pembelian memakai kas tujuan lebih dulu. Kekurangannya dianggap uang baru untuk tujuan itu, jadi setoran dan pembelian tidak dihitung dua kali.
- Naik turun harga belum dihitung sampai unitnya dijual. Hasil penjualan, dividen, dan kupon masuk ke kas tujuan.
- Transaksi yang dibatalkan tidak dihitung.

## Kontribusi yang dibutuhkan

- **Sisa bulan** adalah jumlah bulan penuh dari hari ini (WIB) sampai tanggal target.
- **Kontribusi per bulan** adalah setoran sama besar di akhir tiap bulan yang tersisa, dibulatkan ke atas sampai sen.
- Bila sisanya kurang dari satu bulan, seluruh kekurangan dibutuhkan sekarang.
- Bila tanggalnya sudah lewat dan target belum tercapai, kontribusi tidak dihitung. Tanggalnya perlu diganti.
- Tujuan selalu dihitung dengan **asumsi hasil investasi 0%**. Simulasi boleh memakai asumsi lain, yaitu hasil nominal per tahun yang dimajemukkan tiap bulan, dan asumsinya selalu ikut ditampilkan. Asumsi bukan janji hasil.

## Status

| Status | Artinya |
|---|---|
| Aktif | Dihitung di total dan bisa dipakai untuk rekomendasi. |
| Dijeda | Tetap di daftar, tetapi tidak dihitung di total kontribusi. |
| Selesai | Tetap di daftar tanpa peringatan dan tanpa simulasi. |
| Diarsipkan | Hanya ada di arsip dan tidak bisa ditautkan ke transaksi baru. Transaksinya tetap tercatat, dan tujuannya bisa dipulihkan. |

"Tercapai" dan "Terlambat" bukan status, tetapi hasil hitungan dari dana terkumpul dan tanggal target.

## Kecocokan target alokasi

Setiap kelas aset yang dipakai dibandingkan dengan sisa bulan dan batas risiko dari [profil risiko](risk-profile.md). Ketidakcocokan hanya memunculkan peringatan, tidak menolak tujuan. Bila profil risiko belum dinilai, hal itu ikut diperingatkan karena batas risikonya belum bisa diperiksa.

| Kelas aset | Tingkat risiko umum (1–7) | Jangka waktu minimum |
|---|---|---|
| `cash` | 1 | 0 bulan |
| `money_market_fund` | 1 | 0 bulan |
| `government_bond` | 2 | 24 bulan |
| `bond_fund` | 3 | 12 bulan |
| `corporate_bond` | 4 | 36 bulan |
| `equity_fund` | 5 | 60 bulan |
| `equity` | 6 | 60 bulan |

## Saran alokasi

Saat membuat tujuan, formulir mengisi target alokasi dengan saran berdasarkan sisa waktunya. Saran ini hanya titik awal yang bisa diubah, bukan rekomendasi untuk membeli.

| Sisa waktu minimum | Reksa dana pasar uang | Reksa dana obligasi | Reksa dana saham |
|---|---|---|---|
| 120 bulan | 20% | 20% | 60% |
| 60 bulan | 20% | 40% | 40% |
| 24 bulan | 40% | 60% | 0% |
| 12 bulan | 70% | 30% | 0% |
| 0 bulan | 100% | 0% | 0% |

- **Batas risiko.** Kelas yang melebihi batas diganti dengan kelas yang lebih aman: reksa dana saham menjadi reksa dana obligasi, lalu obligasi negara, lalu pasar uang. Kelas pengganti juga harus cocok dengan sisa waktunya.
- **Kebutuhan likuiditas.** Porsi pasar uang dinaikkan sampai menutup kebutuhan itu, diambil dari kelas yang paling berisiko lebih dulu.
- **Saham dan obligasi korporasi tidak disarankan**, karena satu penerbit saja bisa merugikan seluruh tujuan. Keduanya tetap bisa diisi sendiri.
- Tanpa profil risiko, tidak ada saran.
