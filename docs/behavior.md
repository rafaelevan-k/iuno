# Sinyal perilaku

Iuno mencari lima pola di keputusan yang sudah kamu buat, lalu memberi jeda atau pengingat sebelum keputusan berikutnya. Yang dinilai adalah keputusannya, bukan kepribadianmu. Ini bukan diagnosis psikologis.

Semuanya dihitung di server Iuno dengan aturan tetap, tanpa AI. Aturannya ada di `packages/domain/src/behavior`, dan test memastikan angka di halaman ini sama dengan kodenya. Angka-angka itu adalah keputusan produk Iuno dan belum ditinjau ahli keuangan atau psikolog.

## Apa yang dicari

| Sinyal | Buktinya | Bukti minimum | Rentang |
|---|---|---|---|
| `fomo` | Membeli setelah harga naik paling sedikit 10% dalam 30 hari, dan kamu mencatat perasaan mendesak (bersemangat, terburu-buru, atau takut ketinggalan) di jurnal atau saat menerima rekomendasinya | 2 pembelian | 180 hari |
| `loss_aversion` | Menjual rugi 2% atau lebih dalam 30 hari setelah membeli, sementara ada kepemilikan berumur 90 hari atau lebih tanpa catatan alasan di jurnal | 2 penjualan, paling sedikit 1 dari 3 penjualanmu, dan 1 kepemilikan | 365 hari |
| `recency_bias` | Jual atau beli mengikuti arah harga 90 hari terakhir (5% atau lebih), padahal arah sampai setahun sebelumnya berlawanan atau datar | 3 jual beli, dan paling sedikit 60% dari yang bisa dinilai | 365 hari |
| `risk_drift` | Membeli instrumen dengan tingkat risiko di atas batasmu, sejak profil risikomu terakhir dinilai | 2 pembelian | 180 hari |
| `budget_drift` | Setoran bersih sebulan melebihi 110% budgetmu, atau melebihi sisa pemasukan setelah pengeluaran, sejak kondisi keuanganmu terakhir disimpan | 2 bulan | 3 bulan terakhir |

- **Bukti kurang berarti tidak ada sinyal.** Iuno tidak menampilkan dugaan.
- **Yang tidak bisa dinilai tidak dihitung,** misalnya instrumen tanpa tingkat risiko, atau pembelian tanpa harga di sekitar tanggal yang dibandingkan (paling lama 10 hari sebelumnya).
- **Beberapa transaksi instrumen yang sama di hari yang sama** dianggap satu keputusan.
- **Kas dan reksa dana pasar uang** tidak butuh catatan alasan.
- **Harga dibandingkan dalam satuan unit sekarang,** jadi stock split tidak terlihat sebagai penurunan.
- **Perasaan hanya berasal dari pilihanmu.** Iuno tidak menebaknya dari tulisanmu. Tanpa kunci jurnal di server, `loss_aversion` tidak dicari, dan `fomo` hanya memakai perasaan yang dicatat di keputusan.

## Keyakinan

Keyakinan menunjukkan seberapa banyak buktinya, bukan seberapa kuat polanya. Nilainya mulai dari 0,5 saat buktinya pas minimum, lalu bertambah:

- 0,1 untuk setiap bukti di atas minimum;
- sampai 0,2 menurut seberapa sering pola itu muncul, misalnya 0,1 kalau ada di separuh pembelianmu;
- 0,1 kalau setorannya juga melebihi sisa pemasukanmu.

Nilai tertingginya 0,9, karena beberapa transaksi tidak pernah membuktikan pola dengan pasti. Yang tampil adalah `low` di bawah 0,65, `medium` mulai 0,65, dan `high` mulai 0,8.

## Pengaruhnya

| Sinyal | Yang dilakukan Iuno |
|---|---|
| `fomo` | Rekomendasi beli punya jeda pertimbangan 24 jam. Menerimanya lebih cepat tetap bisa, dengan menulis alasan |
| `loss_aversion` | Rekomendasi beli mengingatkanmu menulis alasan dan rencana jual |
| `recency_bias` | Rekomendasi beli mengingatkanmu melihat kinerja 1 dan 3 tahun serta penurunan terdalam |
| `risk_drift` | Instrumen dengan tingkat risiko 4 ke atas ditahan sampai profil risikomu dinilai ulang |
| `budget_drift` | Tidak ada nominal yang disarankan sampai kondisi keuanganmu disimpan ulang |

- Setiap pengaruh disebut di rekomendasinya (`behavior`), beserta sinyal penyebabnya.
- Sinyal berlaku sejak rekomendasi berikutnya. Deteksi juga dijalankan di awal setiap rekomendasi, jadi kondisi keuangan yang baru disimpan langsung dihitung.
- Jeda pertimbangan selesai lebih awal kalau sinyalnya kamu tolak, hapus, atau matikan.
- Perbandingan yang tampil adalah "2 dari 5 pembelianmu", yaitu dengan keputusanmu sendiri. Iuno belum membandingkannya dengan seberapa sering harga naik lagi setelah kenaikan tajam.

## Kendalimu

| Tindakan | Akibatnya |
|---|---|
| Benarkan | Sinyalnya tetap berlaku, dan statusnya `confirmed` |
| Koreksi | Bukti yang kamu keluarkan tidak dihitung lagi, juga untuk sinyal berikutnya. Kalau sisanya kurang dari minimum, sinyalnya langsung berakhir. Koreksi bisa diubah atau dibatalkan |
| Tolak | Sinyalnya berhenti berpengaruh. Bukti yang sama tidak memunculkannya lagi, tetapi bukti baru bisa |
| Hapus | Seperti menolak, dan isinya dihapus. Yang tersisa hanya rujukan buktinya, selama 400 hari |
| Matikan di [Pengaturan](settings.md) | Pola itu tidak dicari dan tidak dipakai. Saat dinyalakan lagi, pencariannya mulai dari awal |

Setiap tindakan tercatat di jejak audit. Rekomendasi yang sudah terbit tetap menyebut pola yang dipakai waktu itu, karena rekomendasi tidak bisa diubah.

Semuanya ada di tab Pola, `/behavior?tab=patterns` (kode di `apps/web/features/behavior`). Di sana nama sinyalnya ditulis sebagai kejadian, misalnya "Membeli setelah harga naik tajam", bukan istilah psikologi. Setiap bukti punya tautan ke transaksi, jurnal, atau rekomendasinya.

Selama jeda pertimbangan, form keputusan menyebut kapan jedanya selesai dan meminta alasan kalau kamu menerima lebih cepat.

## Kapan dicari

Job `detect_behavior` berjalan setelah transaksi, impor, keputusan, jurnal, kondisi keuangan, profil risiko, atau pengaturan berubah, dan sekali sehari untuk semua. Perubahan dalam 10 detik yang sama dilihat sekaligus sesudahnya, jadi mengirim banyak perubahan offline cukup menjalankannya sekali. Tidak ada yang ditulis kalau hasilnya sama. Sinyal yang buktinya sudah terlalu lama atau hilang akan berakhir sendiri.

## Privasi

- Sinyal menyimpan rujukan ke transaksi, entri jurnal, atau bulannya. Isi jurnal dan perasaannya tidak disalin.
- Sinyal tidak pernah dikirim ke AI. Kalau rekomendasinya ditahan karena sinyal, penjelasannya ditulis Iuno sendiri (`private_reason`), karena AI tidak boleh tahu alasannya.
- **Catatan koreksi disimpan tanpa enkripsi.** Tulis hal yang pribadi di [jurnal](journal.md).

## API

| Alamat | Guna |
|---|---|
| `GET /v1/behavior/signals` | Yang berlaku sekarang. `status=all` juga menampilkan yang sudah berakhir atau ditolak |
| `GET /v1/behavior/signals/:id` | Satu sinyal beserta buktinya |
| `POST …/:id/confirm`, `POST …/:id/dismiss` | Benarkan atau tolak |
| `PUT …/:id/correction` | Semua bukti yang tidak dihitung, dan catatan |
| `DELETE …/:id` | Hapus |

Dua sinyal sejenis tidak pernah berlaku bersamaan. Kalau yang lebih baru sudah ada, membenarkan atau memulihkan yang lama ditolak dengan `SIGNAL_CONFLICT`.
