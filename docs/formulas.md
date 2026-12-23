# Metrik instrumen

Dokumen ini menjelaskan isi `GET /v1/instruments/:id/metrics`: rumusnya, data minimumnya, dan asal nilai acuan yang dipakai test. Kode: `packages/domain/src/metrics` dan `apps/api/src/instruments/metrics.ts`.

Pilihan metrik dan semua ambang di sini adalah keputusan produk Iuno dan **belum ditinjau ahli keuangan**. Versi rumus sekarang: `metrics-v1`.

## Prinsip

- **Data kurang berarti "tidak tersedia", bukan 0.** Setiap metrik tanpa nilai membawa alasan (`reason.code`).
- **Setiap nilai punya `factId`.** Itu baris di `calculated_facts` yang tidak bisa diubah atau dihapus. Isinya nilai, satuan, tanggal data, versi rumus, dan harga terakhir yang dipakai.
- **Data yang sama hanya disimpan sekali.** `snapshot_version` adalah hash SHA-256 dari periode dan semua masukan. Harga yang dikoreksi menghasilkan fakta baru, dan fakta lama tetap ada.
- **Mengubah rumus wajib menaikkan versinya**, supaya nilai lama tidak tercampur dengan yang baru.

Metrik dihitung dari data terkini setiap kali diminta, dan disimpan saat pertama kali muncul. Job `calculate_metrics` ([jobs.md](jobs.md)) melakukan hal yang sama setelah ada harga baru dan sekali setiap hari, supaya riwayatnya lengkap walaupun tidak ada yang membuka halamannya.

## Metrik per kelas aset

| Kelas | Metrik |
|---|---|
| Reksa dana | Return, volatilitas, drawdown, konsistensi, selisih dengan tolok ukur, biaya |
| Obligasi | Yield to maturity, current yield, durasi, pengaruh kenaikan bunga, biaya beli dan jual |
| Saham | Return, volatilitas, drawdown, biaya beli dan jual. Valuasi, profitabilitas, utang, dan nilai transaksi harian selalu `no_source` |
| Kas | Tidak ada |

Iuno belum punya sumber laporan keuangan dan volume transaksi, jadi PER, PBV, ROE, rasio utang, dan nilai transaksi harian saham tidak bisa dihitung.

## Metrik dari harga

Harga dipakai satu per hari WIB: yang terakhir pada hari itu. Harga sebelum stock split diubah dulu ke satuan sekarang ([corporate-actions.md](corporate-actions.md)). Periode berakhir di harga terbaru, atau di hari yang sama untuk semua instrumen saat [dibandingkan](instruments.md#membandingkan-instrumen), dan mulai dari harga terakhir pada atau sebelum tanggal yang sama 1, 3, atau 5 tahun lalu.

**Dividen tidak ada di dalam harga**, jadi return saham di sini belum termasuk dividen.

| Metrik | Rumus | Data minimum |
|---|---|---|
| `return_1y`, `return_3y`, `return_5y` | `(P akhir / P awal)^(365,2425 / hari) − 1` | Ada harga paling lama 10 hari sebelum awal periode |
| `volatility_1y`, `volatility_3y` | Simpangan baku sampel return mingguan × √52 | Sama, dan 90% minggu punya harga baru |
| `max_drawdown_1y`, `max_drawdown_3y` | Nilai terkecil dari `P / puncak sebelumnya − 1` | Sama dengan volatilitas |
| `positive_months_3y` | Bagian dari 36 bulan penuh terakhir yang harganya naik | Ada harga di 37 bulan berturut-turut |
| `excess_return_1y`, `excess_return_3y` | Return per tahun instrumen dikurangi return tolok ukur pada hari yang sama | Keduanya punya harga paling lama 10 hari sebelum awal dan akhir periode |

- **Volatilitas memakai return mingguan**, karena NAB dan harga manual tidak selalu ada setiap hari. Portofolio memakai return harian ([performance.md](performance.md)), jadi kedua angkanya tidak bisa dibandingkan langsung.
- **Selisih dengan tolok ukur bukan Jensen's alpha.** Alpha itu juga butuh beta dan suku bunga bebas risiko. Yang ditampilkan hanya selisih return.
- **Tolok ukur dicari di katalog** berdasarkan kode, lalu nama. Misalnya, ETF yang mengikuti indeksnya bisa dipakai kalau kodenya sama dengan isian tolok ukur. Kalau tidak ketemu, alasannya `unknown_benchmark`.

## Metrik obligasi

Harga dan pokok harus memakai satuan yang sama. Keduanya diubah menjadi harga dalam persen dari pokok: `harga / pokok per unit × 100`. Harga dianggap **harga bersih**, yaitu belum termasuk bunga berjalan.

| Metrik | Rumus | Data minimum |
|---|---|---|
| `current_yield` | `kupon per tahun / harga bersih` | Harga, kupon, pokok per unit |
| `yield_to_maturity` | Bunga `y` yang membuat nilai sekarang semua pembayaran sama dengan harga bersih + bunga berjalan | Ditambah jadwal kupon dan jatuh tempo |
| `duration` | Durasi Macaulay: rata-rata waktu pembayaran dalam tahun, ditimbang nilai sekarangnya | Sama |
| `rate_rise_effect` | Perubahan nilai kalau yield naik 1 poin persentase, dihitung ulang penuh dan bukan perkiraan dari durasi | Sama |

Dengan `m` kupon per tahun, `n` kupon tersisa, dan `w` bagian periode sampai kupon berikutnya:

```
harga bersih + (kupon / m) × (1 − w) = Σ (pembayaran ke-k) / (1 + y / m)^(w + k),  k = 0 … n − 1
```

- `w` dihitung dari jumlah hari sebenarnya (actual/actual). Tanggal kupon dihitung mundur dari jatuh tempo.
- Yield adalah yield nominal dengan bunga majemuk sebanyak `m` kali setahun, seperti fungsi `YIELD` di Excel. Yield kupon bulanan dan setengah tahunan jadi tidak persis setara.
- Kalau tinggal satu kupon, dipakai bunga sederhana, juga seperti di Excel.
- Yield dicari antara −50% dan 200% per tahun. Di luar itu alasannya `not_calculable`, karena hampir pasti harga atau pokoknya salah satuan.
- Pajak kupon belum dihitung. Risiko obligasi dilunasi lebih awal (call) juga belum.
- Obligasi yang sudah jatuh tempo tidak punya yield (`matured`).

## Biaya

| Metrik | Rumus | Data minimum |
|---|---|---|
| `annual_cost` | Biaya pengelolaan per tahun. Sudah dipotong di dalam NAB, jadi jangan dikurangkan lagi dari return | Data biaya yang sudah diperiksa |
| `trading_cost` | Persentase biaya beli + biaya jual | Sama, dan tanpa biaya tetap atau minimum |

Kalau ada biaya tetap atau minimum, persentasenya tergantung nominal, jadi alasannya `depends_on_amount`.

## Alasan tidak tersedia

| Kode | Artinya |
|---|---|
| `no_price` | Belum ada harga |
| `short_history` | Harga pertama lebih baru dari yang dibutuhkan (`neededFrom`, `firstPriceOn`) |
| `sparse_prices` | Riwayatnya cukup panjang, tetapi terlalu banyak yang kosong |
| `missing_facts` | Data instrumen di `facts` belum diisi atau belum diperiksa |
| `unknown_benchmark` | Tolok ukurnya tidak ada di katalog |
| `depends_on_amount` | Tergantung nominal pembelian |
| `matured` | Obligasinya sudah jatuh tempo |
| `no_source` | Iuno belum punya sumber datanya |
| `not_calculable` | Angkanya saling bertentangan |

## Asal nilai acuan di test

Test tidak membandingkan kode dengan dirinya sendiri. Nilai acuannya berasal dari:

1. **Dokumentasi Excel.** Contoh [`YIELD`](https://support.microsoft.com/en-us/excel/functions/yield-function): kupon 5,75%, harga 95,04287, hasil 6,5%. Contoh itu memakai 30 hari per bulan, sedangkan Iuno memakai hari sebenarnya, jadi yang dicocokkan 4 desimal. Contoh [`DURATION`](https://support.microsoft.com/en-us/excel/functions/duration-function): kupon 8%, yield 9%, hasil 10,9191453 tahun, cocok sampai 7 desimal.
2. **Skrip Python terpisah.** Obligasi dihitung dengan rumus anuitas tertutup dan metode Newton pada 50 digit desimal, sedangkan Iuno menjumlahkan pembayaran satu per satu dan mencari dengan membagi dua. Durasinya diturunkan dari kemiringan harga. Volatilitas memakai modul `statistics` bawaan Python.
3. **Hitungan tangan** untuk obligasi yang tinggal satu kupon, ditulis di test-nya.

Property test memakai 500 obligasi acak: harga par pada tanggal kupon selalu menghasilkan YTM sama dengan kuponnya, harga lebih murah selalu memberi yield lebih tinggi, dan kenaikan bunga selalu menurunkan nilai.
