# Hasil backtest

<!-- Di bawah ini ditulis oleh `pnpm backtest --save`. -->

## Kesimpulan

**Tidak ada usulan bobot baru:** datanya buatan. Kebijakan `policy-v1` tetap dipakai.

Batas kesimpulannya:

- **Harganya buatan.** Hasil ini menguji apakah aturannya bekerja dan seberapa peka peringkatnya, bukan bobot mana yang menguntungkan. Return di pasar buatan mengikuti rumus pembuatnya.
- Ketiga investornya contoh. Mereka membeli persis seperti saran, tidak pernah menjual, dan dana daruratnya sudah penuh.

## Data

Keputusan bulanan dari 1 Jan 2016 sampai 31 Des 2025: 120 kali per investor, di 4 pasar.

| Pasar | Harga sejak | Produk | Tidak dijual lagi di akhir |
|---|---|---|---|
| Pasar buatan 1 | 3 Jan 2011 | 10 saham, 6 reksa dana obligasi, 5 reksa dana pasar uang, 7 reksa dana saham, 30 obligasi negara | 5, di luar obligasi |
| Pasar buatan 2 | 3 Jan 2011 | 10 saham, 6 reksa dana obligasi, 5 reksa dana pasar uang, 7 reksa dana saham, 30 obligasi negara | 5, di luar obligasi |
| Pasar buatan 3 | 3 Jan 2011 | 10 saham, 6 reksa dana obligasi, 5 reksa dana pasar uang, 7 reksa dana saham, 30 obligasi negara | 5, di luar obligasi |
| Pasar buatan 4 | 3 Jan 2011 | 10 saham, 6 reksa dana obligasi, 5 reksa dana pasar uang, 7 reksa dana saham, 30 obligasi negara | 5, di luar obligasi |

## Kebijakan policy-v1 dan pembandingnya

Angkanya nilai tengah dari semua pasar; di dalam kurung yang terendah dan tertinggi. Return bukan satu-satunya ukuran, dan sengaja ada di baris terakhir.

### Hati-hati

| Ukuran | Kebijakan policy-v1 | Menabung di pasar uang | Alokasi tetap |
|---|---|---|---|
| Pembelian sesuai profil dan batas | 100,0% | 100,0% | 100,0% |
| Bulan dengan porsi di atas batas | 0,0% | 0,0% | 0,0% |
| Jarak dari target alokasi (poin) | 4,5 (4,3–5,4) | 50,0 | 3,6 (3,1–4,1) |
| Penurunan terdalam | 0,6% (0,5–0,8) | 0,0% | 0,7% (0,4–0,9) |
| Biaya beli dari setoran | 0,06% (0,04–0,07) | 0,00% | 0,08% (0,00–0,25) |
| Biaya produk per tahun | 0,89% (0,77–1,09) | 0,67% (0,56–0,91) | 0,71% (0,61–0,86) |
| Peringkat yang bertahan sebulan | 86,8% (83,7–90,8) | – | – |
| Return per tahun | 7,9% (7,7–8,4) | 8,1% (7,6–8,5) | 8,2% (7,4–8,7) |

### Seimbang

| Ukuran | Kebijakan policy-v1 | Menabung di pasar uang | Alokasi tetap |
|---|---|---|---|
| Pembelian sesuai profil dan batas | 100,0% | 100,0% | 100,0% |
| Bulan dengan porsi di atas batas | 0,0% | 0,0% | 0,0% |
| Jarak dari target alokasi (poin) | 1,6 (1,4–2,2) | 80,0 | 1,6 (1,5–2,3) |
| Penurunan terdalam | 16,0% (10,7–20,3) | 0,0% | 15,9% (11,9–22,0) |
| Biaya beli dari setoran | 0,23% (0,16–0,27) | 0,00% | 0,48% (0,18–0,74) |
| Biaya produk per tahun | 1,67% (1,62–2,22) | 0,67% (0,56–0,91) | 1,23% (0,90–1,69) |
| Peringkat yang bertahan sebulan | 91,0% (90,2–93,6) | – | – |
| Return per tahun | 8,1% (3,5–10,6) | 8,1% (7,6–8,5) | 9,5% (3,8–9,8) |

### Berani

| Ukuran | Kebijakan policy-v1 | Menabung di pasar uang | Alokasi tetap |
|---|---|---|---|
| Pembelian sesuai profil dan batas | 100,0% | 100,0% | 83,3% (78,5–84,8) |
| Bulan dengan porsi di atas batas | 0,0% (0,0–0,8) | 0,0% | 98,8% (97,5–99,2) |
| Jarak dari target alokasi (poin) | 2,2 (1,9–2,3) | 90,0 | 3,2 (2,1–6,8) |
| Penurunan terdalam | 29,0% (19,5–32,9) | 0,0% | 30,0% (20,4–36,6) |
| Biaya beli dari setoran | 0,20% (0,15–0,26) | 0,00% | 0,55% (0,09–0,96) |
| Biaya produk per tahun | 1,62% (1,47–2,09) | 0,67% (0,56–0,91) | 1,03% (0,77–1,56) |
| Peringkat yang bertahan sebulan | 89,6% (89,2–90,9) | – | – |
| Return per tahun | 7,4% (1,8–11,6) | 8,1% (7,6–8,5) | 9,4% (8,0–12,4) |

## Kepekaan bobot

Setiap bobot dibuat lebih berat dan lebih ringan, dan selisihnya dibagi ke bobot lain. "Lebih baik" dan "lebih buruk" menghitung ukuran yang berubah melebihi batas kebetulan, dari semua investor dan pasar.

| Bobot | Urutan tetap sama | Bulan dengan pembelian lain | Lebih baik | Lebih buruk |
|---|---|---|---|---|
| Kesesuaian tujuan −5 | 92,8% | 42,8% | 0 | 0 |
| Kesesuaian tujuan +5 | 93,9% | 36,9% | 0 | 0 |
| Kesesuaian tujuan +10 | 92,9% | 39,6% | 0 | 0 |
| Kesesuaian risiko −5 | 88,8% | 47,3% | 1 | 2 |
| Kesesuaian risiko +5 | 90,6% | 46,5% | 0 | 0 |
| Kesesuaian risiko +10 | 88,1% | 51,6% | 0 | 3 |
| Likuiditas −5 | 93,0% | 40,6% | 0 | 0 |
| Likuiditas +5 | 92,7% | 38,8% | 0 | 0 |
| Likuiditas +10 | 92,4% | 43,1% | 0 | 0 |
| Diversifikasi −5 | 86,1% | 57,8% | 5 | 1 |
| Diversifikasi +5 | 85,0% | 62,5% | 1 | 6 |
| Diversifikasi +10 | 80,1% | 70,9% | 2 | 10 |
| Kualitas −10 | 83,2% | 72,7% | 1 | 6 |
| Kualitas −5 | 88,8% | 56,3% | 0 | 1 |
| Biaya −10 | 82,1% | 71,3% | 1 | 19 |
| Biaya −5 | 88,0% | 62,2% | 0 | 7 |
| Biaya +5 | 89,1% | 52,3% | 6 | 0 |
| Biaya +10 | 84,1% | 60,6% | 12 | 1 |

Tidak diuji karena melanggar aturan kebijakan: Kesesuaian tujuan −10, Kesesuaian risiko −10, Likuiditas −10, Diversifikasi −10, Kualitas +5, Kualitas +10.

## Uji maju

Bobot dipilih hanya dari bulan-bulan sebelum periode uji, lalu dibandingkan dengan bobot sekarang di periode uji.

| Periode uji | Yang terpilih | Saat dipilih: baik / buruk | Saat diuji: baik / buruk | Bertahan |
|---|---|---|---|---|
| Jan 2021–Des 2021 | Biaya +10 | 17 / 1 | 17 / 3 | Ya |
| Jan 2022–Des 2022 | Biaya +10 | 17 / 1 | 13 / 2 | Ya |
| Jan 2023–Des 2023 | Biaya +10 | 16 / 1 | 9 / 1 | Ya |
| Jan 2024–Des 2024 | Biaya +10 | 14 / 1 | 11 / 2 | Ya |
| Jan 2025–Des 2025 | Biaya +10 | 12 / 1 | 9 / 2 | Ya |
