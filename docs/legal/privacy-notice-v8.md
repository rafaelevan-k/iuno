# Pemberitahuan privasi Iuno

Versi: 8
Berlaku sejak: 27 Desember 2026

> **Belum ditinjau ahli hukum.** Teks ini disusun untuk pemakaian pribadi. Tinjau dulu sebelum Iuno dipakai orang lain.

## Siapa yang mengelola datamu

Iuno dipasang dan dijalankan oleh pemiliknya sendiri untuk satu akun. "Pengelola" di dokumen ini adalah orang yang menjalankan server dan database Iuno yang kamu pakai.

## Data yang disimpan

- **Akun:** nama, email, password dalam bentuk hash, passkey, dan pengaturan kode verifikasi. Bila kamu masuk dengan Google, token dari Google juga disimpan.
- **Sesi masuk:** alamat IP, jenis perangkat atau browser, dan waktu masuk, supaya kamu bisa mengenali dan mengeluarkan perangkat.
- **Kondisi keuangan:** pemasukan, pengeluaran, utang, dana darurat, dan budget investasi, beserta riwayat perubahannya.
- **Profil risiko:** jawaban kuesioner dan hasil penilaiannya.
- **Tujuan, transaksi, dan preferensi** yang kamu isi.
- **Jurnal:** alasan, harapan, dan perasaanmu, dalam bentuk terenkripsi.
- **Pola keputusan:** pola yang ditemukan Iuno di transaksi, setoran, keputusan, dan jurnalmu. Yang disimpan adalah jenis polanya, rujukan ke buktinya, angka seperti kenaikan harga atau jumlah setoran, serta tanggapan dan catatanmu tentang pola itu. Isi jurnal dan perasaan yang kamu pilih tidak disalin ke sini.
- **Tinjauan keputusan:** jawabanmu, nilai prosesnya, dan hasil transaksinya, termasuk nominal yang dibandingkan dengan budget-mu. Pelajaran yang kamu tulis disimpan terenkripsi.
- **Percakapan dengan Assistant:** pertanyaanmu, jawabannya, dan data yang dikirim untuk menjawabnya, dalam bentuk terenkripsi.
- **Pemakaian AI:** penyedia, model, jumlah token, biaya, dan waktunya, tanpa isi pertanyaan atau jawabannya.
- **Notifikasi ke perangkat (kalau kamu mengaktifkannya):** alamat browsermu di layanan notifikasinya, kunci untuk mengenkripsi pesannya, kapan terakhir dikirimi, jenis notifikasi yang kamu pilih, dan jam tenangmu.
- **Persetujuan:** apa yang kamu setujui atau cabut, versi teksnya, dan waktunya.
- **Jejak audit:** jenis perubahan, waktu, dan pelakunya. Isi datanya hanya disimpan sebagai sidik digital (hash).
- **Berkas ekspor:** salinan semua datamu dalam bentuk terenkripsi, hanya kalau kamu memintanya, selama paling lama 24 jam.
- **Permintaan hapus akun:** nomor bukti acak, kapan kamu memintanya, dan kapan akunmu dihapus.
- **Pemakaian Iuno:** kapan kamu membukanya, apakah ada halaman yang gagal tampil, berapa lama sampai angka di Ringkasan muncul, dan kapan kamu pertama kali membuka sebuah rekomendasi. Catatan ini tidak memuat nominal atau tulisanmu.
- **Salinan jawaban server** selama 24 jam, supaya permintaan yang terkirim dua kali tidak tercatat dua kali.

Log server mencatat jenis permintaan, statusnya, lamanya, nomor acaknya, serta jenis dan letak galat di kode. Log tidak memuat isi formulir, pencarian, nominal, email, tulisanmu, atau bunyi pesan galat. Untuk membatasi jumlah permintaan, server juga menghitung alamat IP atau ID akun untuk sementara.

Iuno tidak meminta password atau PIN akun broker, bank, maupun aplikasi investasimu.

## Salinan di perangkatmu

Supaya tetap bisa dibaca tanpa koneksi, sebagian datamu disalin ke setiap browser tempat kamu masuk:

- nama dan email akunmu, Ringkasan, kepemilikan, transaksi terbaru, tujuan, pantauan, kondisi keuangan, profil risiko, nilai kualitas keputusan, dan rekomendasi terakhir;
- tulisan jurnal yang belum kamu simpan;
- transaksi dan jurnal yang kamu catat, ubah, atau hapus tanpa koneksi, sampai server menyimpannya.

Jurnal yang sudah tersimpan, percakapan dengan Assistant, dan hasil pencarian tidak disalin.

Salinan ini dienkripsi, dan kuncinya disimpan di browser yang sama. Enkripsi ini **tidak melindungi dari orang yang bisa memakai browsermu**, jadi kunci perangkatmu dan jangan masuk di perangkat bersama.

Semuanya dihapus dari browser saat kamu keluar, atau saat akun lain masuk di browser itu. Kalau sesimu diakhiri dari perangkat lain, salinannya dihapus begitu browser itu terhubung lagi, dan hanya tulisan jurnal yang belum disimpan serta perubahan yang belum terkirim yang tersisa sampai kamu masuk lagi.

## Untuk apa data dipakai

Data dipakai untuk menghitung portofolio, menilai batas risiko, menyusun rekomendasi, mengenali pola keputusanmu, dan menjaga keamanan akun. Catatan pemakaian hanya dipakai untuk menilai apakah Iuno berjalan baik, dan tidak dikirim ke layanan analitik mana pun. Data tidak dijual dan tidak dipakai untuk iklan.

## Pihak lain yang memproses data

- **Supabase** menyediakan database tempat semua data di atas disimpan.
- **Penyedia server** yang dipilih pengelola menjalankan aplikasinya.
- **Google** hanya terlibat bila kamu memilih masuk dengan Google.
- **Layanan notifikasi browsermu** (Google, Mozilla, Apple, atau Microsoft) hanya terlibat bila kamu mengaktifkan notifikasi di suatu perangkat, seperti dijelaskan di bawah.
- **Sentry** hanya terlibat bila pengelola mengaktifkannya untuk mencari penyebab galat. Yang diterimanya sama dengan isi log di atas, dari server dan dari browsermu, tanpa nama, email, ID akun, nominal, atau tulisanmu. Browsermu mengirimnya langsung, jadi alamat IP-mu terlihat saat dikirim. Iuno meminta Sentry tidak menyimpannya.
- **Penyedia AI** hanya menerima data bila kamu menyetujuinya, seperti dijelaskan di bawah.

Server mereka bisa berada di luar Indonesia.

## Notifikasi ke perangkat (opsional)

Semua notifikasi ke perangkat mati sebelum kamu mengaktifkannya, dan setiap jenisnya bisa kamu pilih sendiri.

- **Yang dikirim** hanya jenis notifikasinya dan kode acaknya, dalam bentuk terenkripsi. Layanan notifikasi tidak bisa membaca isinya, tetapi tahu kapan sebuah pesan dikirim ke browsermu.
- **Yang tampil di layar kunci** hanya kalimat umum, misalnya "Ada kabar dari pantauanmu". Nominal, harga, nama produk, dan isi rekomendasi tidak pernah dikirim. Rinciannya hanya bisa dibaca di dalam Iuno.
- Alamat perangkat dihapus saat kamu menonaktifkan notifikasinya, atau saat layanan notifikasi menyatakan alamat itu sudah tidak berlaku.

## Pemrosesan oleh AI (opsional)

AI tidak aktif sebelum kamu menyetujuinya. Iuno tetap menghitung portofolio dan rekomendasi tanpa AI. Assistant tidak bisa menjawab tanpa AI.

- Persetujuan diberikan **per penyedia AI**. Mengganti penyedia berarti data dikirim ke perusahaan lain, jadi Iuno meminta persetujuan lagi.
- **Untuk menjelaskan rekomendasi,** yang dikirim adalah fakta di balik rekomendasi itu, misalnya nominal, harga, dan dana daruratmu.
- **Untuk menjawab pertanyaan di Assistant,** yang dikirim adalah pertanyaanmu, paling banyak tiga pertanyaan dan jawaban sebelumnya di percakapan yang sama, dan data yang dibutuhkan untuk menjawabnya: ringkasan portofolio dan kepemilikan, tujuan beserta namanya, kondisi keuangan, dan profil risiko. Setiap jenis data bisa kamu matikan sebelum bertanya. Setelah dijawab, kamu bisa melihat persis apa yang terkirim.
- **Apa pun yang kamu ketik di pertanyaan ikut terkirim.** Jangan menulis password, nomor rekening, atau data orang lain di sana.
- **Yang tidak pernah dikirim:** nama akun, email, transaksi satu per satu beserta catatannya, jawaban kuesioner, perasaan yang kamu catat di jurnal, pola keputusanmu, dan tinjauan keputusanmu. Rekomendasi yang ditahan karena pola keputusan dijelaskan oleh Iuno sendiri, tanpa AI. ID akunmu diganti kode acak yang tetap.
- **Jurnal memerlukan persetujuan terpisah.** Setelah disetujui pun, hanya entri yang kamu izinkan yang ikut, dan hanya kalau kamu menyalakannya untuk pertanyaan itu.
- Data yang sudah diterima penyedia AI mengikuti kebijakan penyedia itu. Mencabut persetujuan menghentikan pengiriman berikutnya, tetapi tidak menarik kembali data yang sudah terkirim.

## Berapa lama data disimpan

Data utama disimpan selama akunmu ada. Percakapan yang kamu hapus langsung hilang, dan yang tidak dilanjutkan terhapus sendiri setelah masa simpannya, bawaannya 90 hari. Percakapan, jurnal yang dihapus, catatan pemakaian AI, catatan bahwa ekspor pernah dibuat, dan data sinkronisasi punya masa simpan yang bisa kamu atur di **Pengaturan > Privasi dan data**. Berkas ekspornya sendiri selalu dihapus setelah 24 jam, atau begitu kamu keluar. Catatan pemakaian Iuno dihapus setelah 400 hari.

Pola keputusan yang kamu hapus menyisakan rujukan buktinya selama 400 hari, supaya pola yang sama tidak muncul lagi dari bukti yang sama. Isinya langsung dihapus. Rekomendasi yang sudah terbit tetap menyebut pola yang dipakai waktu itu.

## Menghapus akun

Kamu bisa menghapus akunmu sendiri di **Pengaturan > Privasi dan data**.

- **Begitu diminta,** semua perangkat dikeluarkan, notifikasi ke perangkat berhenti, dan berkas ekspor dihapus.
- **Selama 7 hari** kamu masih bisa masuk dan membatalkannya. Datamu belum dihapus.
- **Setelah 7 hari** semua data pribadimu dihapus dari database dan tidak bisa dikembalikan.
- **Yang tersisa** hanya bukti penghapusan, berisi nomor acak dan waktunya tanpa menunjuk ke kamu, serta katalog yang dipakai bersama: instrumen, harga, aksi korporasi, dan indikator, termasuk yang kamu tambahkan.
- **Di luar jangkauan Iuno:** cadangan database masih memuat datamu sampai cadangan itu dihapus pengelola, dan data yang sudah diterima penyedia AI mengikuti kebijakan penyedia itu.

## Kendali di tanganmu

- **Pola keputusan** bisa kamu lihat, benarkan, perbaiki, tolak, atau hapus. Setiap jenis pola juga bisa kamu matikan di Pengaturan. Pola menjelaskan keputusan, bukan kepribadianmu, dan bukan diagnosis.
- **Mencabut persetujuan** bisa dilakukan kapan saja. Mencabut persetujuan privasi juga menghentikan semua pemrosesan AI dan rekomendasi nominal. Data yang sudah tersimpan tidak otomatis terhapus.
- **Memperbaiki data** bisa dilakukan di halaman masing-masing. Riwayat versi lama tetap disimpan supaya perhitungan lama bisa ditelusuri.
- **Mengekspor data** memberimu satu berkas berisi semua datamu, termasuk jurnal dan percakapan yang di server terenkripsi. Berkas yang sudah kamu unduh tidak terkunci, jadi simpan di tempat yang aman.
- **Menghapus akun** dijelaskan di atas. Ekspor dan hapus akun hanya bisa diminta dalam 10 menit setelah kamu masuk.

## Perubahan teks ini

Bila teks ini berubah, versinya naik dan Iuno meminta persetujuanmu lagi. Versi lama tetap disimpan.
