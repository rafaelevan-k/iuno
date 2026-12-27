# Skor kandidat

Kandidat yang [lolos pemeriksaan kelayakan](eligibility.md) diberi skor 0 sampai 100, lalu diperingkat. Kodenya ada di `packages/domain/src/scoring`, dan test memastikan tabel di bawah sama dengan kebijakan yang tersimpan.

Bobot komponen berasal dari contoh di PRD. Semua ukuran dan ambangnya adalah keputusan produk Iuno, belum dikalibrasi dengan data nyata, dan belum ditinjau ahli keuangan. [Backtest](backtest.md) sudah mengujinya di pasar buatan.

## Prinsip

- **Skor tidak meloloskan apa pun.** Kandidat yang melanggar satu batas tidak pernah diberi skor.
- **Peringkat hanya berlaku di dalam jenis yang sama.** Skor 70 untuk saham tidak bisa dibandingkan dengan 70 untuk pasar uang.
- **Yang tidak diketahui tidak memberi poin.** Nilainya tidak diganti dengan nilai tengah, dan alasannya ikut dikembalikan. Karena itu melengkapi data tidak pernah menurunkan skor.
- **Return masa lalu menentukan paling banyak 10 poin** dari 100. Yang termasuk: `return_1y`, `return_3y`, `return_5y`, `excess_return_1y`, `excess_return_3y`, dan `positive_months_3y`. Kebijakan yang melewati batas ini ditolak.
- **Masukan yang sama selalu memberi hasil yang sama.** Hitungannya memakai bilangan bulat, dan pembulatan hanya di akhir.

## Cara menghitung

1. Setiap ukuran diubah menjadi 0–100 secara garis lurus: nilai "Terburuk" atau lebih buruk menjadi 0, nilai "Terbaik" atau lebih baik menjadi 100.
2. Skor komponen adalah rata-rata tertimbang ukurannya.
3. Skor akhir adalah rata-rata tertimbang keenam komponen.
4. **Kelengkapan** adalah jumlah bobot yang datanya ada. Keyakinan tinggi butuh kelengkapan minimal 85%, sedang minimal 60%, dan di bawah itu rendah.
5. Kalau poinnya sama, yang datanya lebih lengkap didahulukan, lalu yang ID-nya lebih kecil.

## Bobot

| Komponen | Bobot | Yang dinilai |
|---|---|---|
| `goalFit` | 25% | Kesesuaian dengan target alokasi dan tanggal kebutuhan |
| `riskFit` | 20% | Jarak dari batas risikomu dan besar naik turunnya |
| `liquidityFit` | 15% | Seberapa cepat uangnya bisa kembali |
| `diversificationBenefit` | 15% | Seberapa sedikit kamu sudah memilikinya |
| `quality` | 15% | Kualitas menurut data jenis itu |
| `costEfficiency` | 10% | Biaya |

## Ukuran yang dihitung untukmu

Ukuran ini bergantung pada portofolio dan tujuanmu, jadi tidak punya `factId` dari katalog.

| Ukuran | Satuan | Arti |
|---|---|---|
| `class_need` | persen | Bagian target kelas aset yang belum terpenuhi. Kelas tanpa target bernilai 0, dan tanpa tujuan sama sekali datanya dianggap tidak ada (`no_target`) |
| `horizon_headroom` | persen | Waktu yang tersedia dibanding jangka waktu minimal produk |
| `maturity_gap` | bulan | Jarak antara jatuh tempo dan tanggal kebutuhan, ke arah mana pun |
| `risk_margin` | tingkat | Batas risikomu dikurangi tingkat risiko produk |
| `days_to_cash` | hari | Masa kunci + waktu penyelesaian. Produk yang hanya bisa dijual pada masa tertentu ditambah 90 hari |
| `instrument_share` | persen | Porsi instrumen ini di portofoliomu sekarang |
| `issuer_share` | persen | Porsi penerbitnya. Untuk saham dan obligasi korporasi dijumlahkan; untuk yang lain hanya produk sejenisnya |
| `category_share` | persen | Porsi sektor atau kategori yang sama di kelas itu |
| `round_trip_cost` | persen | Biaya beli dan jual untuk nominal yang bisa kamu investasikan |

Ukuran lain adalah [metrik instrumen](formulas.md), dan masing-masing membawa `factId` yang membuktikan nilainya.

## Ukuran per jenis

### `money_market_fund`

| Komponen | Ukuran | Bobot | Terburuk | Terbaik |
|---|---|---|---|---|
| `goalFit` | `class_need` | 70% | 0 | 100 |
| `goalFit` | `horizon_headroom` | 30% | 0 | 200 |
| `riskFit` | `risk_margin` | 60% | −2 | 2 |
| `riskFit` | `max_drawdown_1y` | 40% | −1 | 0 |
| `liquidityFit` | `days_to_cash` | 100% | 10 | 1 |
| `diversificationBenefit` | `instrument_share` | 100% | 100 | 0 |
| `quality` | `volatility_1y` | 40% | 1 | 0 |
| `quality` | `return_1y` | 30% | 2 | 7 |
| `quality` | `positive_months_3y` | 30% | 80 | 100 |
| `costEfficiency` | `annual_cost` | 70% | 2 | 0.25 |
| `costEfficiency` | `round_trip_cost` | 30% | 1 | 0 |

### `bond_fund`

| Komponen | Ukuran | Bobot | Terburuk | Terbaik |
|---|---|---|---|---|
| `goalFit` | `class_need` | 70% | 0 | 100 |
| `goalFit` | `horizon_headroom` | 30% | 0 | 200 |
| `riskFit` | `risk_margin` | 50% | −2 | 2 |
| `riskFit` | `volatility_3y` | 50% | 10 | 2 |
| `liquidityFit` | `days_to_cash` | 100% | 14 | 1 |
| `diversificationBenefit` | `instrument_share` | 70% | 40 | 0 |
| `diversificationBenefit` | `issuer_share` | 30% | 60 | 0 |
| `quality` | `max_drawdown_3y` | 40% | −15 | −2 |
| `quality` | `excess_return_3y` | 30% | −3 | 2 |
| `quality` | `positive_months_3y` | 30% | 40 | 80 |
| `costEfficiency` | `annual_cost` | 70% | 3 | 0.5 |
| `costEfficiency` | `round_trip_cost` | 30% | 3 | 0 |

### `equity_fund`

| Komponen | Ukuran | Bobot | Terburuk | Terbaik |
|---|---|---|---|---|
| `goalFit` | `class_need` | 70% | 0 | 100 |
| `goalFit` | `horizon_headroom` | 30% | 0 | 200 |
| `riskFit` | `risk_margin` | 50% | −2 | 2 |
| `riskFit` | `volatility_3y` | 50% | 30 | 10 |
| `liquidityFit` | `days_to_cash` | 100% | 14 | 1 |
| `diversificationBenefit` | `instrument_share` | 70% | 40 | 0 |
| `diversificationBenefit` | `issuer_share` | 30% | 60 | 0 |
| `quality` | `max_drawdown_3y` | 40% | −50 | −10 |
| `quality` | `excess_return_3y` | 30% | −8 | 5 |
| `quality` | `positive_months_3y` | 30% | 40 | 70 |
| `costEfficiency` | `annual_cost` | 70% | 5 | 0.5 |
| `costEfficiency` | `round_trip_cost` | 30% | 4 | 0 |

### `equity`

| Komponen | Ukuran | Bobot | Terburuk | Terbaik |
|---|---|---|---|---|
| `goalFit` | `class_need` | 70% | 0 | 100 |
| `goalFit` | `horizon_headroom` | 30% | 0 | 200 |
| `riskFit` | `risk_margin` | 40% | −2 | 2 |
| `riskFit` | `volatility_3y` | 30% | 60 | 15 |
| `riskFit` | `max_drawdown_3y` | 30% | −70 | −15 |
| `liquidityFit` | `days_to_cash` | 50% | 7 | 1 |
| `liquidityFit` | `daily_traded_value` | 50% | 1000000000 | 20000000000 |
| `diversificationBenefit` | `issuer_share` | 60% | 10 | 0 |
| `diversificationBenefit` | `category_share` | 40% | 30 | 0 |
| `quality` | `return_on_equity` | 40% | 0 | 20 |
| `quality` | `debt_to_equity` | 30% | 2 | 0 |
| `quality` | `excess_return_3y` | 15% | −15 | 10 |
| `quality` | `positive_months_3y` | 15% | 40 | 65 |
| `costEfficiency` | `round_trip_cost` | 100% | 1 | 0.1 |

### `retail_government_bond`

| Komponen | Ukuran | Bobot | Terburuk | Terbaik |
|---|---|---|---|---|
| `goalFit` | `class_need` | 60% | 0 | 100 |
| `goalFit` | `maturity_gap` | 40% | 60 | 0 |
| `riskFit` | `risk_margin` | 50% | −2 | 2 |
| `riskFit` | `rate_rise_effect` | 50% | −10 | 0 |
| `liquidityFit` | `days_to_cash` | 100% | 1095 | 7 |
| `diversificationBenefit` | `instrument_share` | 100% | 40 | 0 |
| `quality` | `yield_to_maturity` | 100% | 3 | 9 |
| `costEfficiency` | `round_trip_cost` | 100% | 1 | 0 |

## Yang perlu diketahui

- **Saham jarang bisa mencapai skor penuh.** Iuno belum punya sumber laporan keuangan dan nilai transaksi harian, jadi `return_on_equity`, `debt_to_equity`, dan `daily_traded_value` selalu kosong. Valuasi seperti PER sengaja tidak dinilai, karena harga murah belum tentu berarti salah harga.
- **Obligasi korporasi dan obligasi pemerintah tradable tidak punya ukuran.** Mengaktifkannya butuh versi kebijakan baru. Untuk obligasi korporasi, ratingnya harus ikut dinilai; kalau tidak, yield tinggi dari penerbit berisiko akan tampak bagus.
- **Ambang yield dan return pasar uang** cocok untuk tingkat bunga sekarang. Kalau suku bunga berubah jauh, ambangnya perlu versi baru.

## Mengubah kebijakan

Kebijakan disimpan di tabel `recommendation_policy_versions`. Isinya tidak bisa diubah atau dihapus; yang bisa diganti hanya versi mana yang aktif. Untuk mengubah bobot atau ambang:

1. Buat versi baru dengan nama baru lewat `addPolicy` (`apps/api/src/recommendations/policy.ts`). Kebijakan yang tidak masuk akal ditolak, misalnya bobot yang tidak berjumlah 100%.
2. Uji dulu dengan [backtest](backtest.md). Usulan bobot dari backtest juga tersimpan sebagai versi nonaktif.
3. Aktifkan dengan `pnpm policy activate <versi>`; `pnpm policy` menampilkan daftarnya. Versi lama tetap ada, jadi rekomendasi lama masih bisa dihitung ulang.

Selain bobot dan ukuran, satu versi juga memuat batas usia harga, [aturan kelayakan](eligibility.md), dan batas porsi yang berlaku kalau kamu belum mengatur sendiri di [preferensi](settings.md).
