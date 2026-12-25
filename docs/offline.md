# Iuno tanpa koneksi

Saat koneksi putus, Iuno tetap terbuka dan data terakhirnya tetap bisa dibaca:

- **Service worker** menyimpan aplikasinya. Kodenya di `apps/web/service-worker/`; `pnpm build` menghasilkan
  `apps/web/public/sw.js` dari sana.
- **IndexedDB** menyimpan salinan data pengguna yang terenkripsi. Kodenya di `apps/web/lib/offline/`.

Perubahan data masih butuh koneksi. Tombolnya tetap terlihat, tetapi menjelaskan alasannya saat ditekan.

## Yang disimpan service worker

| Isi | Cara | Nama cache |
|---|---|---|
| Berkas aplikasi di `/_next/static/` | Disimpan semua saat versi baru dipasang | `iuno-shell-<versi>` |
| Halaman statis, termasuk halaman offline | Disimpan semua saat versi baru dipasang | `iuno-shell-<versi>` |
| Katalog: daftar, detail, metrik, harga, dan perbandingan instrumen | Dijawab dari perangkat, lalu diperbarui di belakang layar | `iuno-catalog` |

Halaman statis Iuno hanya kerangka. HTML-nya sama untuk semua orang, dan datanya baru diambil setelah halaman terbuka,
jadi tidak ada data pribadi di dalamnya. Halaman yang tidak statis, misalnya detail instrumen, diganti halaman offline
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

- **Hanya yang ada di daftar yang disimpan.** Daftarnya di `snapshots.ts`. Jurnal yang tersimpan, percakapan dengan
  Assistant, dan hasil pencarian tidak pernah ikut.
- **Kapan dipakai:** hanya kalau server tidak bisa dihubungi. Jawaban seperti "tidak ditemukan" atau "masuk dulu" tidak
  pernah diganti salinan.
- **Umur data** selalu tampil di atas halaman, dari waktu data itu diterima, bukan waktu dibaca.
- **Kapan dibuat:** setiap kali data dimuat. Empat detik setelah halaman pertama terbuka, sisanya dimuat satu per satu.
- **Kontrak API berubah:** salinan lama tidak dipakai, karena bentuknya bisa berbeda.
- **Keluar** menghapus seluruh database. **Akun lain masuk** menghapus isinya sebelum apa pun disimpan. **Sesi berakhir**
  menghapus salinan, tetapi menyisakan draf jurnal sampai akun yang sama masuk lagi.
- **Penyimpanan penuh:** salinan dihapus supaya draf tetap muat, dan pengguna diberi tahu sekali. Browser yang menolak
  IndexedDB membuat Iuno berjalan tanpa salinan.

### Enkripsinya, dan batasnya

Isi `snapshots` dan `drafts` dienkripsi dengan AES-GCM. Kuncinya dibuat di perangkat dan tidak bisa diekspor oleh skrip.
Baris yang diubah atau ditukar tempatnya tidak bisa dibuka.

Enkripsi ini **tidak** melindungi dari orang yang bisa memakai profil browser itu, atau dari skrip yang berhasil berjalan
di halaman Iuno, karena kuncinya ada di browser yang sama. Yang melindungi dari itu adalah kunci layar perangkat. Yang
tidak dienkripsi: ID akun, waktu, dan nama kueri, termasuk ID rekomendasi.

### Mengubah susunannya

Versi yang sudah dirilis di `database.ts` tidak pernah diubah. Tambahkan `this.version(n)` berisi tabel yang berbeda, dan
`upgrade` kalau barisnya ikut berubah. `database.test.ts` membuat perangkat dengan versi lama dan memastikan isinya masih
bisa dibuka. `upgrade` tidak bisa membuka bagian terenkripsi, karena transaksinya selesai selama WebCrypto bekerja.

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
