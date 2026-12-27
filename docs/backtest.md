# Backtest kebijakan rekomendasi

Backtest menguji [bobot skor](scoring.md) dengan masa lalu: apa yang akan disarankan Iuno setiap bulan, dan apa yang terjadi sesudahnya. Hasil terakhirnya ada di [backtest-report.md](backtest-report.md).

Backtest tidak pernah mengganti bobot. Paling jauh ia menyimpan usulan sebagai versi kebijakan nonaktif, dan pemilik yang memutuskan.

## Menjalankan

| Perintah | Isi |
|---|---|
| `pnpm backtest` | Menguji `RECOMMENDATION_POLICY_V1` di empat pasar buatan, sekitar 6 menit. Tambahkan `--save` untuk memperbarui [laporannya](backtest-report.md). |
| `pnpm backtest:recorded` | Menguji kebijakan yang aktif dengan harga di database (`DATABASE_URL`). Hanya membaca. `--from 2024-01-01` memilih bulan pertamanya. |
| `pnpm backtest:recorded --propose` | Sama, lalu menyimpan usulannya sebagai versi nonaktif, kalau ada. |
| `pnpm policy` | Daftar versi kebijakan dan mana yang aktif. |
| `pnpm policy activate <versi>` | Memakai versi itu untuk rekomendasi berikutnya. |

## Tidak mengintip masa depan

Semua data dibaca lewat `PointInTimeMarket.at(saat)` di `packages/backtest/src/market.ts`. Setiap baris membawa saat ia diketahui. Kalau sumber data mengembalikan baris yang baru diketahui sesudahnya, backtest berhenti dengan `LookAheadError`, bukan melewatinya diam-diam. Ini berlaku untuk harga, koreksi harga, biaya dan risiko produk, status, stock split, kupon, dan pelunasan.

- **Test menyuntikkan data masa depan** untuk keenam jenis data itu, dan semuanya ditolak (`simulate.test.ts`, `market.test.ts`).
- **Mengubah semua data setelah suatu tanggal** tidak mengubah satu keputusan pun sebelum tanggal itu.
- **Keputusan dibuat pukul 20.00 WIB**, dan pesanannya memakai harga pertama dari hari sesudahnya. Koreksi harga baru berlaku sejak diterbitkan.
- **Produk yang tutup, disuspensi, atau bangkrut tetap ikut** sampai saat itu, dan ruginya dihitung.

## Pipeline yang sama

Snapshot setiap bulan masuk ke `decide` di `packages/domain`, fungsi yang juga dipakai API. Jadi kelayakan, skor, batas porsi, dan pembagian nominalnya tidak ditulis ulang. Metriknya juga dihitung `calculateMetrics` yang sama.

Tiga investor contoh menyetor jumlah yang sama setiap bulan dan membeli persis seperti saran. Hasilnya dibandingkan dengan dua cara sederhana:

- **Menabung di pasar uang:** semuanya ke reksa dana pasar uang termurah.
- **Alokasi tetap:** mengisi porsi target dengan produk termurah di setiap jenis, tanpa skor dan tanpa batas.

## Yang diukur

| Ukuran | Lebih baik | Batas kebetulan |
|---|---|---|
| Pembelian sesuai profil dan batas | naik | 0 |
| Bulan dengan porsi di atas batas | turun | 2 poin |
| Jarak dari target alokasi | turun | 1 poin |
| Penurunan terdalam | turun | 1 poin |
| Biaya beli dari setoran | turun | 0,1 poin |
| Biaya produk per tahun | turun | 0,1 poin |
| Peringkat yang bertahan sebulan | naik | 2 poin |
| Return per tahun | naik | 0,5 poin |

Setiap ukuran bernilai sama, jadi return hanya satu dari delapan. Kesesuaian diperiksa oleh kode terpisah dari pipeline, supaya kebijakan tidak menilai dirinya sendiri.

## Kapan bobot baru diusulkan

Setiap bobot dicoba 5 dan 10 poin lebih berat dan lebih ringan. Selisihnya dibagi ke bobot lain, dan variasi yang melanggar aturan kebijakan tidak diuji. Lalu bobot terbaik dipilih dari bulan-bulan awal (minimal 60) dan diuji di 12 bulan berikutnya, berulang sampai datanya habis.

Usulan hanya muncul kalau **semua** ini terpenuhi:

1. harganya tercatat, bukan buatan;
2. ada setidaknya 3 periode uji;
3. pilihannya unggul di setidaknya dua pertiga periode uji;
4. tidak ada investor yang pembeliannya menjadi kurang sesuai.

Kalau tidak, bobot yang sekarang tetap dipakai dan laporannya menyebut alasannya.

## Temuan sejauh ini

Dari pasar buatan, jadi ini tentang perilaku aturannya, bukan tentang keuntungan:

- **Kebijakan tidak pernah menyarankan yang di luar profil atau batas.** Alokasi tetap melanggar batas per emiten di sekitar satu dari enam pembelian investor paling berani.
- **Kebijakan memilih produk yang lebih mahal** daripada alokasi tetap: 1,6–1,7% dibanding 1,0–1,2% per tahun untuk dua investor yang memegang reksa dana saham. Return tengahnya juga lebih rendah.
- **Bobot biaya paling berpengaruh.** Menaikkannya memperbaiki lebih banyak ukuran daripada yang diperburuknya, di semua periode uji. Ini belum bukti: di pasar buatan biaya langsung mengurangi harga, sedangkan keunggulan manajer hanya acak. Bobot ini yang paling layak diuji dulu saat harga tercatatnya cukup.
- **Pilihan teratas mudah bergeser.** Perubahan 5 poin mengganti pembelian di 37–63% bulan, walau 85–94% urutannya tetap. Banyak skor berdekatan, jadi selisih tipis tidak perlu dibaca sebagai "lebih baik".

## Yang belum bisa

- **Riwayat fakta produk belum disimpan.** Katalog hanya tahu biaya dan risiko yang sekarang, yang berlaku sejak tanggal pemeriksaannya. Memeriksa ulang produk menggeser tanggal itu maju, jadi masa yang bisa diuji ikut memendek. Backtest dengan harga tercatat baru berguna setelah versi lama fakta disimpan.
- **Dividen dan kupon tidak tercatat**, jadi saham dan obligasi tampak lebih buruk dari kenyataannya.
- **Penjualan tidak disimulasikan**, sama seperti Iuno yang tidak pernah menyuruh menjual.
- **Kalibrasi probabilitas** tidak diukur, karena skor bukan perkiraan peluang.
