# Simulasi skenario

Simulasi menghitung apa yang terjadi pada portofolio, tujuan, dana darurat, dan uang yang bisa diinvestasikan kalau keadaan berubah hari ini. Tidak ada yang disimpan, dan ini bukan ramalan. Kodenya ada di `packages/domain/src/scenarios`, dan test memastikan tabel di halaman ini sama dengan kodenya.

Asumsi di sini adalah keputusan produk Iuno (versi `scenario-v1`) dan belum ditinjau ahli keuangan. Setiap hasil menyebut versinya. Mengubah angka berarti membuat versi baru.

## Yang bisa diubah

| Parameter | Batas | Arti |
|---|---|---|
| `rateChange` | −5 sampai 5 | Poin persentase perubahan suku bunga pasar |
| `marketDropPercent` | 0 sampai 90 | Penurunan harga saham |
| `incomeDropPercent` | 0 sampai 100 | Bagian pemasukan yang hilang |
| `incomeDropMonths` | 1 sampai 24 | Berapa bulan pemasukan itu hilang |
| `contributionChangePercent` | −100 sampai 200 | Perubahan budget investasi bulanan |

Semuanya bisa digabung. Tanpa perubahan apa pun, hasilnya persis sama dengan keadaan sekarang.

## Penurunan pasar

Setiap kelas aset turun sebagian dari penurunan harga saham. Contohnya, kalau saham turun 20%, reksa dana obligasi turun 15% × 20% = 3%.

| Kelas aset | Bagian dari penurunan saham |
|---|---|
| `cash` | 0% |
| `money_market_fund` | 0% |
| `government_bond` | 10% |
| `bond_fund` | 15% |
| `corporate_bond` | 30% |
| `equity_fund` | 100% |
| `equity` | 100% |

Bagian untuk obligasi hanya menggambarkan kepercayaan pasar yang turun. Dampak suku bunganya dihitung terpisah. Semua saham dianggap turun sama besar, padahal satu saham bisa turun jauh lebih dalam.

## Suku bunga

- **Obligasi**: semua pembayaran yang tersisa dinilai ulang dengan imbal hasil yang baru, dari harga terakhirnya. Durasinya ikut ditampilkan: untuk perubahan kecil, harga turun kira-kira sebesar durasi × kenaikan bunga. Untuk perubahan besar, durasi saja terlalu kasar.
- **Obligasi tanpa durasi**: kalau kupon, jadwal kupon, nilai pokok, jatuh tempo, atau harganya belum diisi, dampaknya **tidak dapat dihitung**, dan datanya yang kurang disebutkan. Nilainya di total belum memuat dampak bunga.
- **Reksa dana obligasi**: juga tidak dapat dihitung, karena Iuno belum punya sumber durasinya.
- **Saham dan reksa dana saham**: bisa ikut bergerak, tetapi besarnya tidak diperkirakan. Pakai penurunan pasar.
- **Pasar uang, kas, obligasi yang sudah lunas, serta SBR dan ST**: nilainya dianggap tetap. SBR dan ST tidak diperdagangkan dan dibayar kembali sebesar pokoknya.

Kalau pasar dan suku bunga berubah bersamaan, keduanya dikalikan.

## Pemasukan dan dana darurat

Pemasukan yang hilang ditutup berurutan:

1. dari sisa pemasukan yang tidak diinvestasikan;
2. dengan mengurangi investasi bulanan;
3. dari dana darurat.

Kalau dana daruratnya tidak cukup, hasilnya menyebut bulan ketika dana itu habis dan pengeluaran yang belum tertutup. Pengeluaran dianggap tetap. Setelah pemasukan pulih, investasi bulanan kembali seperti semula.

## Tujuan

- Hanya tujuan yang aktif yang dihitung.
- Dana tujuan dicatat sebesar harga belinya, jadi turun dengan persentase yang sama seperti nilai instrumennya.
- Setiap bulan, tujuan dengan prioritas tertinggi menerima uang yang dibutuhkannya supaya selesai tepat waktu, lalu tujuan berikutnya. Kekurangan selama pemasukan turun dikejar setelahnya kalau budgetnya cukup.
- Hasil investasi dianggap 0%.

## Kelayakan

Pemeriksaan [dana darurat dan kas](eligibility.md) diulang dengan keadaan yang baru, dengan anggapan satu bulan budget investasi sudah tersedia. Kelas aset yang porsinya melewati batasmu juga ditandai.

## Pilihan siap pakai

| ID | Suku bunga | Pasar | Pemasukan | Kontribusi |
|---|---|---|---|---|
| `rate_up` | 1 | 0% | 0% | 0% |
| `rate_down` | −1 | 0% | 0% | 0% |
| `market_correction` | 0 | 20% | 0% | 0% |
| `market_crash` | 0 | 50% | 0% | 0% |
| `income_loss` | 0 | 0% | 100% selama 3 bulan | 0% |
| `contribution_halved` | 0 | 0% | 0% | −50% |
| `crisis` | 2 | 40% | 50% selama 6 bulan | 0% |

## Halaman

Halamannya ada di `/portfolio/scenarios`, ditautkan dari Portofolio, Dashboard, Tujuan, dan Assistant.

- Alamatnya menyimpan pilihan: `?scenario=market_crash` untuk pilihan siap pakai, atau `?scenario=custom&market=30&rate=1&income=50&months=6&contribution=-20` untuk parameter sendiri. Parameter yang tidak berubah tidak ditulis.
- Isian di luar batas tidak dikirim ke API. Hasil sebelumnya disembunyikan supaya tidak dikira hasil isian yang baru.
- Asumsi yang tampil di samping hasil hanya yang dipakai skenario itu.
- Hasil dihitung ulang setiap kali halaman dibuka dan setiap kali transaksi berubah.
