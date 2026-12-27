# Watchlist dan alert

Watchlist berisi instrumen yang kamu pantau beserta alasannya. Setiap instrumen
hanya bisa dipantau sekali, paling banyak 200 instrumen.

## Yang dicatat

| Isian | Wajib | Dipakai untuk |
|---|---|---|
| Alasan | Ya | Mengingatkan kenapa instrumen ini dipantau |
| Catatan | Tidak | Hal lain yang ingin diingat |
| Target harga | Tidak | Alert saat harga turun sampai target (untuk membeli) atau naik sampai target (untuk menjual) |
| Target imbal hasil | Tidak | Catatan saja. Belum ada sumber data imbal hasil, jadi tidak dibandingkan dengan apa pun |
| Tanggal tinjau | Tidak | Alert mulai hari itu sampai tanggalnya diganti. Tanggal yang sudah lewat langsung jatuh tempo |

Target harga dihitung dalam unit hari ini. Setelah stock split 1:5, target
Rp9.000 menjadi Rp1.800.

## Di halaman web

- **Tab Watchlist** di Jelajahi (`/explore?tab=watchlist`) menampilkan yang perlu
  perhatian lebih dulu, lalu menurut nama.
- **Jarak ke target** adalah perubahan harga yang masih dibutuhkan, dihitung dari
  harga terbaru. Kalau harganya usang atau tidak wajar, itu ikut ditulis.
- **Terbeli dengan budget** membandingkan pembelian paling sedikit dengan budget
  investasi per bulan di kondisi keuanganmu, bukan dengan saldo kas.
- **Hapus** langsung berlaku. "Urungkan" muncul selama 15 detik dan memulihkan
  semua isian, juga kalau tanggal tinjaunya sudah lewat.
- **Panel notifikasi** diperbarui tiap 5 menit dan setelah kamu mencatat harga.
  Membuka notifikasi menandainya sudah dibaca. "Tandai semua dibaca" tidak
  menyentuh notifikasi yang datang setelah daftarnya dimuat. Setiap notifikasi
  menuju sumbernya: instrumennya, atau tab Tinjauan.

## Kapan alert muncul

| Alert | Muncul | Berakhir |
|---|---|---|
| Target harga tercapai | Harga terbaru berstatus `valid` mencapai target | Harga `valid` berikutnya menjauh lagi, atau targetnya diganti |
| Harga belum diperbarui | Harga terakhir sudah usang ([batas usia](prices.md)) | Ada harga baru |
| Saatnya meninjau | Tanggal tinjau tiba | Tanggalnya diganti |

- Harga yang ditandai tidak wajar, usang, atau tidak valid tidak memunculkan dan
  tidak mengakhiri alert target. Alasannya: angka yang meragukan tidak boleh
  mendorong keputusan. Harga tidak wajar tetap begitu walaupun sudah kamu
  konfirmasi, jadi alert-nya menunggu harga berikutnya.
- Instrumen yang belum pernah punya harga tidak dianggap usang.

## Supaya tidak membanjiri

Alert yang sama diberitahukan paling banyak sekali dalam 7 hari. Kalau harga
bolak-balik di sekitar target, status di watchlist mengikuti harga, tetapi
notifikasinya tidak berulang. Kalau alert muncul lagi dalam masa jeda dan masih
berlaku setelah 7 hari, barulah diberitahukan lagi.

Menghapus lalu menambahkan lagi instrumen yang sama tidak mengulang jeda itu.
Target atau tanggal tinjau yang lain dianggap alert baru.

## Kapan diperiksa

- Setelah harga dicatat, diimpor, atau diambil otomatis, untuk semua akun yang
  memantau instrumennya.
- Setelah watchlist diubah.
- Sekali setiap hari lewat job `check_alerts`, karena harga menjadi usang dan
  tanggal tinjau tiba tanpa ada data baru.

Kalau pemeriksaan setelah harga masuk gagal, harganya tetap tersimpan dan
pemeriksaan berikutnya menyusul.

## Notifikasi

Setiap alert yang diberitahukan menjadi satu notifikasi di `GET /v1/notifications`,
dengan status sudah dibaca atau belum. Isinya menyebut nama instrumen dan harga,
jadi hanya boleh tampil di dalam aplikasi. Yang sampai ke layar kunci adalah kalimat
umum tanpa data finansial ([notifications.md](notifications.md)).

Jeda 7 hari dan syarat harga `valid` adalah keputusan bawaan Iuno.
