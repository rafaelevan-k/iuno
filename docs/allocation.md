# Pembagian nominal

Setelah kandidat [lolos pemeriksaan](eligibility.md) dan [diberi skor](scoring.md), uangmu dibagi ke pembelian yang benar-benar bisa dilakukan. Kodenya ada di `packages/domain/src/allocation`, dan test memastikan angka di halaman ini sama dengan kodenya.

Bagaimana rencananya menjadi rekomendasi dijelaskan di [recommendations.md](recommendations.md).

Aturan di sini adalah keputusan produk Iuno dan belum ditinjau ahli keuangan. Tidak membeli adalah jawaban yang sah.

## Batas yang tidak pernah dilanggar

- Semua pembelian, biaya, dan cadangan harga bersama-sama tidak melebihi [uang yang bisa diinvestasikan](eligibility.md#uang-yang-bisa-diinvestasikan).
- Saham dan obligasi dibeli dalam lot utuh. Reksa dana dibeli dalam kelipatan Rp1.000, dan jumlah unitnya adalah perkiraan karena NAB-nya baru diketahui setelah pesanan.
- Setiap pembelian mencapai minimum pembeliannya.
- Porsi kelas aset dan penerbit setelah semua pembelian tidak melewati batasmu.
- Hanya kelas aset yang ada di targetmu yang dibeli.
- Selama dana darurat belum mencapai target, targetnya diganti menjadi 100% pasar uang.

## Cadangan harga

Harga bisa naik sebelum pesananmu diproses, jadi sebagian uang disisihkan:

| Jenis | Cadangan | Alasan |
|---|---|---|
| `money_market_fund` | 0% | Dibeli dengan nominal |
| `bond_fund` | 0% | Dibeli dengan nominal |
| `equity_fund` | 0% | Dibeli dengan nominal |
| `equity` | 3% | Harga bursa bergerak setiap hari |
| `corporate_bond` | 1% | Harga pasar sekunder |
| `retail_government_bond` | 0% | Harga penawarannya tetap |
| `tradable_government_bond` | 1% | Harga pasar sekunder |

Biaya dihitung dari nominal termasuk cadangan, jadi angka yang ditampilkan adalah yang tertinggi.

## Rencana terbaik

Iuno mencoba semua kombinasi yang berisi paling banyak 3 pembelian, dari 3 kandidat terbaik per jenis yang bisa dibeli. Di setiap kombinasi, uang dibagikan sedikit demi sedikit ke pembelian yang paling mendekatkan portofoliomu ke target. Kombinasi yang menjauhkan portofoliomu dari target dibuang, lalu sisanya diberi nilai 0–100:

| Bagian | Bobot | Arti |
|---|---|---|
| Kedekatan | 60% | Seberapa dekat ke target, dibanding kombinasi yang paling mendekatkan |
| Skor | 30% | Skor kandidat dibanding yang terbaik di jenisnya, ditimbang menurut nominal. Skor antarjenis tidak pernah dibandingkan |
| Biaya | 10% | 100 tanpa biaya, 0 mulai biaya 5% dari nominal |

Kalau nilainya sama, yang dipilih adalah yang lebih dekat ke target, lalu yang pembeliannya lebih sedikit, lalu menurut ID. Karena itu masukan yang sama selalu memberi rencana yang sama.

Pembagiannya adalah pendekatan, bukan hitungan semua nominal yang mungkin. Dalam uji acak dengan nominal kecil, hasilnya selalu mencapai lebih dari 97% perbaikan terbaik yang bisa dicapai.

**Jarak ke target** adalah jumlah kuadrat dari kekurangan atau kelebihan tiap kelas aset, ditambah kuadrat uang yang menganggur. Kuadrat membuat kelas yang paling jauh dari target didahulukan. Uang menganggur dihitung supaya uang baru tidak selalu tersisa, tetapi cadangan kas tidak ikut dihitung karena memang sengaja disimpan. Akibatnya, sebuah kelas bisa dibeli sedikit melewati targetnya kalau kelas lain sedang tidak bisa dibeli.

## Kalau tidak ada yang dibeli

- **`ACCUMULATE_CASH`**: uangnya belum cukup. Hasilnya menyebut uang yang harus ada, kekurangannya, dan perkiraan jumlah bulan dari tambahan bulananmu. Yang dipilih adalah pembelian yang butuh uang paling sedikit.
- **`HOLD`**: yang bisa dibeli sudah mencapai target, tidak ada yang cocok dengan targetmu, atau menabungnya butuh lebih dari 24 bulan.

Kalau dana darurat di bawah 1 bulan pengeluaran, yang dikumpulkan adalah dana darurat, bukan uang untuk membeli. Perkiraan bulannya menganggap harga dan minimum pembelian tidak berubah.

## Yang membatasi rencana

| Kode | Arti |
|---|---|
| `cash` | Uangnya habis |
| `lot_size` | Sisanya kurang dari satu lot |
| `minimum_purchase` | Uangnya kurang dari pembelian terkecil, termasuk biaya dan cadangan harga |
| `asset_class_exposure` | Lebih banyak akan melewati batas kelas aset |
| `issuer_exposure` | Lebih banyak akan melewati batas penerbit |
| `target_reached` | Lebih banyak akan menjauhkan portofolio dari target |
| `no_target` | Yang lolos tidak ada di targetmu |
| `purchase_count` | Pembelian keempat masih akan membantu |
