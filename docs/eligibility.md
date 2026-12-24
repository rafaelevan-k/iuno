# Kelayakan kandidat

Sebelum diberi skor, setiap instrumen diperiksa terhadap batas milikmu. Yang melanggar satu batas saja tidak bisa direkomendasikan, sebagus apa pun angkanya. Kodenya ada di `packages/domain/src/eligibility` dan `packages/domain/src/gates`, dan test memastikan tabel di bawah sama dengan kodenya.

Aturan di halaman ini adalah keputusan produk Iuno, bukan standar regulator, dan belum ditinjau ahli keuangan. Kalau tidak ada yang lolos, jawabannya adalah tidak membeli. Yang lolos [diberi skor](scoring.md), lalu uangmu [dibagi](allocation.md).

## Uang yang bisa diinvestasikan

```text
uang bebas   = kas bebas yang kamu konfirmasi − kebutuhan likuiditas
dasar        = yang lebih kecil antara budget periode dan uang bebas
bisa dipakai = dasar − pembelian yang sudah direncanakan − cadangan kas
```

Kebutuhan likuiditas berasal dari kondisi keuanganmu: uang yang akan terpakai dalam waktu dekat. Hasilnya tidak pernah kurang dari 0.

## Dana darurat

Dana darurat didahulukan, secara bertingkat:

| Dana darurat | Yang boleh dibeli |
|---|---|
| Di bawah 1 bulan pengeluaran | Tidak ada |
| Dari situ sampai di bawah target | Hanya reksa dana pasar uang, karena uangnya tetap mudah diambil |
| Mencapai target | Semua yang lolos pemeriksaan lain |

Targetnya diambil dari kondisi keuanganmu, dengan bawaan 3 bulan pengeluaran. Batas bawah 1 bulan tetap berlaku walaupun targetmu lebih kecil.

## Jenis yang boleh direkomendasikan

| Jenis | Aktif |
|---|---|
| `money_market_fund` | Ya |
| `bond_fund` | Ya |
| `equity_fund` | Ya |
| `equity` | Ya |
| `retail_government_bond` | Ya |
| `tradable_government_bond` | Tidak |
| `corporate_bond` | Tidak |

Jenis yang tidak aktif tetap bisa dicatat di portofolio. Kas bukan kandidat; menyimpan uang adalah hasil dari tidak membeli.

Katalog hanya mengenal satu kelas untuk obligasi pemerintah. SBN ritel dikenali dari serinya di kolom kode, atau di nama kalau kodenya kosong: ORI, SR, SBR, dan ST diikuti tiga angka, misalnya `ORI026T3`. Yang lain dianggap obligasi tradable. Sukuk wakaf (SWR) tidak termasuk, karena imbal hasilnya disalurkan untuk wakaf.

## Alasan penolakan

Setiap kandidat mendapat **semua** alasan yang berlaku, bukan hanya yang pertama. Tiap alasan membawa nilai yang ditemukan dan batasnya.

| Kode | Kapan | Nilai | Batas |
|---|---|---|---|
| `goal_not_active` | Tujuannya dijeda, selesai, atau diarsipkan | Status tujuan | `active` |
| `emergency_fund_below_floor` | Dana darurat di bawah batas bawah | Dana darurat | Batas bawah dalam Rupiah |
| `emergency_fund_below_target` | Dana darurat di bawah target; tidak berlaku untuk pasar uang | Dana darurat | Target |
| `no_investable_cash` | Tidak ada uang tersisa untuk membeli | Dasar | Pembelian yang direncanakan + cadangan kas |
| `instrument_not_active` | Instrumen berhenti diperdagangkan | Status instrumen | `active` |
| `currency_not_supported` | Bukan Rupiah | Mata uang | `IDR` |
| `kind_not_enabled` | Jenisnya tidak aktif di tabel di atas | Jenis | — |
| `excluded_instrument` | Ada di daftar larangan | ID instrumen | — |
| `excluded_issuer` | Penerbitnya ada di daftar larangan | Nama penerbit | — |
| `issuer_unknown` | Penerbit saham atau obligasi korporasi belum diisi, atau penerbit apa pun saat kamu punya larangan penerbit | `none` | — |
| `metadata_unverified` | Data produknya belum pernah diverifikasi | `none` | — |
| `metadata_incomplete` | Ada data wajib yang kosong, termasuk tanggal jatuh tempo untuk produk yang hanya cair saat jatuh tempo | Nama datanya | — |
| `no_price` | Belum ada harga | `none` | — |
| `price_stale` | Harganya terlalu lama | Usia dalam hari | Batas hari kelas itu |
| `price_from_future` | Waktu harga setelah waktu pemeriksaan | Waktu harga | Waktu pemeriksaan |
| `risk_above_limit` | Tingkat risikonya di atas batas profilmu | Tingkat risiko | Tingkat tertinggi |
| `budget_drift` | Setoranmu melebihi rencana dan kondisi keuanganmu belum dikonfirmasi ([sinyal perilaku](behavior.md)) | `none` | — |
| `risk_drift` | Pembelian terakhirmu melebihi batas risikomu dan profil risikomu belum dinilai ulang; hanya untuk yang risikonya tinggi | Tingkat risiko | Tingkat tertinggi sampai dinilai ulang |
| `knowledge_too_low` | Saham atau obligasi korporasi, sedangkan skor pengetahuanmu di bawah batas | Skor | Skor minimal |
| `horizon_too_short` | Uangnya dibutuhkan sebelum jangka waktu minimal produk | Bulan yang tersedia | Bulan minimal |
| `not_liquid_in_time` | Uang hasil penjualan baru kembali setelah tanggal kebutuhan | Tanggal uang kembali | Tanggal kebutuhan |
| `matured` | Obligasinya sudah jatuh tempo | Tanggal jatuh tempo | Hari ini |
| `below_minimum_purchase` | Uangnya tidak cukup untuk satu pembelian dan biayanya | Uang yang bisa dipakai | Pembelian terkecil + biaya |
| `asset_class_exposure` | Porsi kelas asetnya melewati batas | Porsi setelah pembelian terkecil | Batas kelas |
| `issuer_exposure` | Porsi penerbitnya melewati batas | Porsi setelah pembelian terkecil | Batas penerbit |

## Pembelian terkecil

- **Reksa dana** dibeli dengan nominal, jadi pembelian terkecilnya adalah minimum pembelian.
- **Saham dan obligasi** dibeli dalam kelipatan lot. Jumlah lotnya ditambah sampai minimum pembelian tercapai.
- **Minimum obligasi dihitung dari nilai pokok**, sedangkan yang dibayar adalah harganya. Obligasi dengan minimum Rp1.000.000 dan harga 98,5% cukup dibeli dengan Rp985.000.
- **Biaya beli** adalah persentase ditambah biaya tetap, tetapi tidak kurang dari biaya minimum. Pecahan sen dibulatkan ke atas.

## Porsi setelah membeli

Porsi dihitung seolah-olah pembelian terkecil sudah dilakukan, terhadap seluruh portofolio setelah biaya. Kalau uangnya belum cukup, kekurangannya dianggap ada. Kas yang dihitung adalah yang lebih besar antara kas di ledger dan uang yang bisa dipakai, supaya uang yang belum dicatat sebagai setoran tidak membuat pembelian pertama tampak seperti seluruh portofoliomu.

Batasnya berasal dari [preferensi](settings.md). Batas 100% berarti tidak dibatasi. Batas penerbit hanya untuk saham dan obligasi korporasi, dan keduanya dijumlahkan untuk nama penerbit yang sama. Kepemilikan yang penerbitnya kosong tidak bisa ikut dijumlahkan.

## Waktu dan profil risiko

- **Tanggal kebutuhan** adalah tanggal tujuan. Tanpa tujuan, dipakai jawaban "Kapan sebagian besar dana ini akan kamu pakai?" dengan waktu terpendek dari pilihannya: 0, 12, 36, atau 60 bulan.
- **Uang kembali** dihitung dari masa kunci, lalu waktu penyelesaian yang dibulatkan ke minggu penuh karena akhir pekan tidak dihitung. Produk yang hanya cair saat jatuh tempo memakai tanggal jatuh temponya.
- **Pengetahuan:** saham dan obligasi satu perusahaan butuh skor pengetahuan minimal 50. Reksa dana dan SBN ritel tidak dibatasi.
- **Toleransi rugi** tidak menyaring apa pun. Batas risiko sudah diambil dari nilai terendah antara kemampuan dan kemauan, dan toleransi rugi dipakai untuk menjelaskan rekomendasi.

## Yang belum diperiksa

- **Masa penawaran SBN ritel.** Iuno tidak punya datanya, jadi SBN ritel yang lolos bisa saja sedang tidak dijual.
- **Hari libur bursa** dalam waktu penyelesaian.
- **Reksa dana yang hanya cair saat jatuh tempo**, seperti reksa dana terproteksi. Katalog hanya menyimpan tanggal jatuh tempo untuk obligasi, jadi reksa dana seperti ini selalu tertolak dengan `metadata_incomplete`.
