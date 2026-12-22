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
