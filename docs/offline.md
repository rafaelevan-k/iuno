# Iuno tanpa koneksi

Saat koneksi putus, Iuno tetap terbuka, data terakhirnya tetap bisa dibaca, dan transaksi serta jurnal tetap bisa dicatat:

- **Service worker** menyimpan aplikasinya. Kodenya di `apps/web/service-worker/`; `pnpm build` menghasilkan
  `apps/web/public/sw.js` dari sana.
- **IndexedDB** menyimpan salinan data pengguna dan perubahan yang belum terkirim, terenkripsi. Kodenya di
  `apps/web/lib/offline/`.

Perubahan lain, misalnya tujuan dan pengaturan, masih butuh koneksi. Tombolnya tetap terlihat, tetapi menjelaskan
alasannya saat ditekan.

## Yang disimpan service worker

| Isi | Cara | Nama cache |
|---|---|---|
| Berkas aplikasi di `/_next/static/` | Disimpan semua saat versi baru dipasang | `iuno-shell-<versi>` |
| Halaman statis, termasuk halaman offline | Disimpan semua saat versi baru dipasang | `iuno-shell-<versi>` |
| Katalog: daftar, detail, metrik, harga, dan perbandingan instrumen | Dijawab dari perangkat, lalu diperbarui di belakang layar | `iuno-catalog` |

Setiap halaman yang disimpan membawa [aturan keamanannya](threat-model.md#kebijakan-keamanan-di-halaman-web) di dalam HTML, jadi tetap berlaku tanpa koneksi.

Halaman statis Iuno hanya kerangka. HTML-nya sama untuk semua orang, dan datanya baru diambil setelah halaman terbuka,
jadi tidak ada data pribadi di dalamnya. [Belajar istilah](glossary.md) isinya sudah lengkap di HTML. Halaman yang tidak statis, misalnya detail instrumen, diganti halaman offline
saat tidak ada koneksi. Detail rekomendasi punya satu halaman pengganti untuk semua ID (`/recommendations/offline`), yang
membaca ID-nya dari alamat. Daftar halaman pengganti ada di `STAND_INS` di `service-worker/shared.ts`.

Selebihnya langsung ke jaringan dan **tidak pernah disimpan** di Cache Storage: login, semua perubahan, aliran SSE,
portofolio, rekomendasi, tujuan, jurnal, dan pengaturan. Daftar alamat katalog ditulis satu per satu di `worker.ts`,
jadi alamat API baru tidak ikut tersimpan tanpa sengaja.

- **Katalog yang usang:** jawaban dari perangkat yang ternyata sudah berubah membuat halaman memuat ulang datanya sendiri.
- **Setelah ada perubahan:** katalog di perangkat dihapus, dan selama 30 detik berikutnya selalu ditanyakan ke server.
- **Setelah keluar:** semua cache dihapus. Aplikasinya disimpan lagi saat pengguna masuk kembali.

## Salinan data di IndexedDB

| Tabel | Isi |
|---|---|
| `owner` | ID akun yang masuk dan kunci enkripsinya. Paling banyak satu baris |
| `snapshots` | Jawaban terakhir server untuk Ringkasan, kepemilikan, 25 transaksi terbaru, tujuan, daftar instrumen, pantauan, kondisi keuangan, profil risiko, kualitas keputusan, dan rekomendasi yang terakhir dibuka. Paling banyak 40 |
| `drafts` | Tulisan jurnal yang belum disimpan |
| `operations` | Antrean: transaksi dan jurnal yang belum dipastikan server |

- **Hanya yang ada di daftar yang disimpan.** Daftarnya di `snapshots.ts`. Jurnal yang tersimpan, percakapan dengan
  Assistant, dan hasil pencarian tidak pernah ikut.
- **Kapan dipakai:** hanya kalau server tidak bisa dihubungi. Jawaban seperti "tidak ditemukan" atau "masuk dulu" tidak
  pernah diganti salinan.
- **Umur data** selalu tampil di atas halaman, dari waktu data itu diterima, bukan waktu dibaca.
- **Kapan dibuat:** setiap kali data dimuat. Kodenya sendiri (`storage.ts`) baru dimuat setelah halaman pertama terbuka, supaya tidak memperlambatnya, kecuali halaman itu membutuhkannya lebih dulu. Empat detik setelah halaman pertama terbuka, sisanya dimuat satu per satu.
- **Kontrak API berubah:** salinan lama tidak dipakai, karena bentuknya bisa berbeda.
- **Keluar** menghapus seluruh database. **Akun lain masuk** menghapus isinya sebelum apa pun disimpan. **Sesi berakhir**
  menghapus salinan, tetapi menyisakan draf jurnal dan antrean sampai akun yang sama masuk lagi.
- **Penyimpanan penuh:** salinan dihapus supaya draf dan antrean tetap muat, dan pengguna diberi tahu sekali. Browser yang menolak
  IndexedDB membuat Iuno berjalan tanpa salinan.

### Enkripsinya, dan batasnya

Isi `snapshots`, `drafts`, dan `operations` dienkripsi dengan AES-GCM. Kuncinya dibuat di perangkat dan tidak bisa diekspor oleh skrip.
Baris yang diubah atau ditukar tempatnya tidak bisa dibuka.

Enkripsi ini **tidak** melindungi dari orang yang bisa memakai profil browser itu, atau dari skrip yang berhasil berjalan
di halaman Iuno, karena kuncinya ada di browser yang sama. Yang melindungi dari itu adalah kunci layar perangkat. Yang
tidak dienkripsi: ID akun, waktu, nama kueri termasuk ID rekomendasi, serta jenis, ID, dan status perubahan di antrean.

### Mengubah susunannya

Versi yang sudah dirilis di `database.ts` tidak pernah diubah. Tambahkan `this.version(n)` berisi tabel yang berbeda, dan
`upgrade` kalau barisnya ikut berubah. `database.test.ts` membuat perangkat dengan versi lama dan memastikan isinya masih
bisa dibuka. `upgrade` tidak bisa membuka bagian terenkripsi, karena transaksinya selesai selama WebCrypto bekerja.

## Antrean perubahan

Transaksi dan jurnal selalu lewat antrean, juga saat ada koneksi. Setiap perubahan ditulis ke perangkat dulu, lalu
dikirim ke `POST /v1/sync/batch` ([sync.md](sync.md)). Karena itu browser yang ditutup di tengah jalan tidak menghilangkan
apa pun, dan ID operasi yang tetap membuat pengiriman ulang tidak pernah menggandakannya. Formulirnya menunggu jawaban
paling lama 10 detik; setelah itu perubahan dianggap tersimpan di perangkat dan dikirim di belakang layar.

| Status | Artinya | Yang terlihat |
|---|---|---|
| `waiting` | Belum dipastikan server | "Belum terkirim". Masih bisa diubah, dan bisa dibuang selama belum pernah dicoba dikirim |
| `failed` | Ditolak server, atau 8 kali gagal | "Perlu diperbaiki" beserta alasannya. Formulirnya terbuka dengan isian dan kesalahan dari server |
| `conflict` | Data itu juga diubah dari tempat lain | "Perlu kamu pilih", dengan tautan ke [layar konflik](sync.md#layar-konflik) selama ada koneksi. Perubahan untuk data lain tetap dikirim |

- **Perubahan bertumpuk:** perubahan atas data yang belum terkirim menggantikan yang lama. Kalau yang lama mungkin sudah
  sampai di server, perubahan baru menunjuk ke operasi lama itu. Aturannya di `chain.ts`.
- **Kapan dikirim:** saat disimpan, Iuno dibuka, koneksi kembali, pengguna kembali ke tab, dan lewat tombol "Kirim
  sekarang" di halaman Sinkronisasi. Browser yang mendukung Background Sync juga mengirimnya setelah Iuno ditutup.
- **Satu pengirim:** Web Lock `iuno-queue` membuat hanya satu tab atau service worker yang mengirim pada satu waktu.
- **Mencoba lagi:** setelah 30 detik, lalu dua kali lebih lama setiap kali, paling lama 30 menit. Server yang tidak bisa
  dihubungi tidak dihitung sebagai percobaan.
- **Angka di layar:** kas, kepemilikan, dan progres tujuan dihitung server, jadi perubahan yang belum terkirim belum
  termasuk. Halamannya mengatakannya di dekat angka itu.
- **Keluar** menghapus antrean. Kalau masih ada isinya, pengguna ditanya dulu.
- **Browser yang menolak IndexedDB:** perubahan langsung dikirim, dan formulirnya tetap terbuka sampai berhasil.

## Mengetahui ada tidaknya koneksi

Browser hanya tahu ada jaringan atau tidak, bukan apakah Iuno bisa dihubungi. Karena itu `connection.ts` mengikuti jawaban
server: jawaban apa pun berarti terhubung, dan hanya `GET /v1/ready` yang gagal yang berarti terputus. Permintaan lain yang
gagal memicu pemeriksaan itu sekali. Selama terputus, pemeriksaannya diulang setiap 5 detik; setelah tersambung, salinan di
layar diganti data baru.

## Versi baru

1. Browser memeriksa `sw.js` setiap halaman dimuat, dan paling sering sekali per jam saat pengguna kembali ke aplikasi yang
   terus terbuka.
2. Versi baru diunduh di belakang layar, lalu menunggu. Halaman yang terbuka tetap memakai versi lamanya.
3. Muncul pemberitahuan "Versi baru Iuno siap". Halaman baru dimuat ulang kalau pengguna menekan "Perbarui".
4. Selama ada isian yang belum tersimpan, pemberitahuannya ditahan. Kalau isian dimulai setelah pemberitahuan muncul, tombol
   "Perbarui" meminta isian itu disimpan atau ditutup dulu.

Berkas satu versi sebelumnya tetap disimpan, karena tab lain mungkin masih memakainya.

## Mengapa bukan Serwist

Serwist 9.6 punya integrasi untuk Turbopack (`@serwist/turbopack`), tetapi cara menyimpannya tidak cocok dengan Iuno:

- Halaman produk mengalihkan pengunjung yang belum masuk ke `/login`. Serwist menyimpan hasil pengalihan itu, sehingga
  halaman login akan tersimpan sebagai Dashboard.
- Serwist hanya mengisi daftarnya saat versi baru dipasang. Iuno menghapus semuanya saat keluar dan harus mengisinya lagi
  tanpa versi baru.

Tanpa daftar itu, yang tersisa hanya beberapa aturan pendek, jadi service worker ditulis sendiri.

## Untuk pengembang

- `pnpm dev` tidak memakai service worker, dan melepas yang tertinggal dari build sebelumnya di alamat yang sama.
- `scripts/build-service-worker.mjs` membaca hasil `next build`. Build gagal kalau Dashboard, Portofolio,
  halaman offline, atau halaman pengganti rekomendasi tidak ada di daftarnya.
- `sw.js` harus dijawab tanpa cache yang lama. `next start` sudah mengirim `max-age=0`.
