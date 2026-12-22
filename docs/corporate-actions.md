# Aksi korporasi

Stock split, reverse split, saham bonus, pembagian unit reksa dana, dan jatuh tempo obligasi. Kode: `packages/domain/src/portfolio/unit-actions.ts`, `apps/api/src/instruments/corporate-actions.ts`, dan tabel `corporate_actions`.

Aturan pembulatan dan jatuh tempo di halaman ini keputusan untuk Iuno, dan belum ditinjau ahli keuangan.

## Yang dicatat

| Jenis | Untuk | Contoh rasio (`unitsBefore` → `unitsAfter`) |
|---|---|---|
| `stock_split` | Saham | 1 → 5 |
| `reverse_split` | Saham | 10 → 1 |
| `bonus_shares` | Saham | 10 → 11 (satu saham bonus per sepuluh) |
| `unit_distribution` | Reksa dana | 1 → 1,0125 |
| `bond_maturity` | Obligasi | Tanpa rasio; isi nilai pokok per unit |

Setiap aksi juga menyimpan tanggal efektif dan sumbernya. **Tanggal efektif adalah hari pertama (WIB) yang memakai jumlah unit baru.** Transaksi dan harga di tanggal itu sudah dianggap memakai unit baru.

Aksi berlaku untuk instrumennya, jadi semua transaksi instrumen itu ikut. Aksi yang tanggalnya belum tiba boleh dicatat, dan baru dihitung pada harinya.

## Pengaruhnya

- **Unit** dikalikan rasio. **Total modal tidak pernah berubah**; biaya rata-rata per unit yang menyesuaikan.
- **Harga lama** dibandingkan dan dipakai dalam unit yang berlaku pada tanggal penilaian. Harga aslinya tetap tersimpan (`unitPrice`), dan nilai setaranya ada di `adjustedUnitPrice`. Return dihitung dari harga yang disesuaikan, jadi tidak melonjak di tanggal split.
- **Pemeriksaan harga tidak wajar** memakai harga yang disesuaikan. Tanpa aksi yang tercatat, harga setelah split tetap ditandai untuk diperiksa.
- **Penjualan** diperiksa terhadap unit yang ada pada waktunya, termasuk di impor CSV dan pembatalan impor.

Tidak ada hasil turunan yang disimpan. Aksi dari masa lalu langsung ikut dihitung di mana-mana, dan berhenti dihitung setelah dibatalkan. Kalau nanti ada hasil yang disimpan, seperti snapshot portofolio harian, hasil sejak tanggal efektif harus dihitung ulang.

## Pecahan sisa

`fractionRule` menentukan nasib pecahan setelah rasio diterapkan pada **seluruh kepemilikan**, bukan per pembelian:

| Nilai | Hasil |
|---|---|
| `keep` (bawaan) | Pecahannya tetap ada. Kalau dibayar tunai, catat sebagai transaksi jual |
| `down`, `up`, `nearest` | Dibulatkan ke unit utuh, mengikuti pengumuman emiten |

Modal pecahan yang hilang pindah ke unit yang tersisa. Kepemilikan yang terlalu kecil untuk satu unit utuh tetap memakai pecahannya, supaya modalnya tidak hilang. Selisih pembulatan masuk ke pembelian yang paling baru.

## Jatuh tempo obligasi

Setelah tanggal jatuh tempo, obligasi dinilai sebesar **nilai pokok per unit**, bukan harga pasar terakhir, dan ditandai lewat `maturedOn`. Unit dan kas tidak berubah sendiri. Uang pokok yang diterima dicatat pengguna sebagai transaksi jual, sehingga tidak terhitung dua kali kalau transaksinya juga datang dari impor.

## Kesalahan dan penolakan

Baris yang tersimpan tidak bisa diubah atau dihapus. Aksi yang salah dibatalkan (`DELETE`), tetap terlihat di daftar, lalu dicatat ulang.

Ditolak dengan `409`:

- aksi dengan jenis dan tanggal yang sama sudah tercatat, atau obligasinya sudah punya tanggal jatuh tempo;
- mencatat atau membatalkannya membuat penjualan yang sudah ada melebihi unit yang dimiliki;
- menggabungkan dua instrumen yang aksinya berbeda. Catat aksi yang sama di keduanya dulu.

Peringatan pada harga yang sudah tersimpan tidak hilang setelah aksinya dicatat. Karena itu, catat aksinya sebelum harga barunya.
