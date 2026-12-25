# Iuno tanpa koneksi

Iuno tetap terbuka saat koneksi putus karena sebuah service worker menyimpan aplikasinya di perangkat. Kodenya di
`apps/web/service-worker/`; `pnpm build` menghasilkan `apps/web/public/sw.js` dari sana.

## Yang disimpan service worker

| Isi | Cara | Nama cache |
|---|---|---|
| Berkas aplikasi di `/_next/static/` | Disimpan semua saat versi baru dipasang | `iuno-shell-<versi>` |
| Halaman statis, termasuk halaman offline | Disimpan semua saat versi baru dipasang | `iuno-shell-<versi>` |
| Katalog: daftar, detail, metrik, harga, dan perbandingan instrumen | Dijawab dari perangkat, lalu diperbarui di belakang layar | `iuno-catalog` |

Halaman statis Iuno hanya kerangka. HTML-nya sama untuk semua orang, dan datanya baru diambil setelah halaman terbuka,
jadi tidak ada data pribadi di dalamnya. Halaman yang tidak statis, misalnya detail instrumen dan detail rekomendasi,
diganti halaman offline saat tidak ada koneksi.

Selebihnya langsung ke jaringan dan **tidak pernah disimpan** di Cache Storage: login, semua perubahan, aliran SSE,
portofolio, rekomendasi, tujuan, jurnal, dan pengaturan. Daftar alamat katalog ditulis satu per satu di `worker.ts`,
jadi alamat API baru tidak ikut tersimpan tanpa sengaja.

- **Katalog yang usang:** jawaban dari perangkat yang ternyata sudah berubah membuat halaman memuat ulang datanya sendiri.
- **Setelah ada perubahan:** katalog di perangkat dihapus, dan selama 30 detik berikutnya selalu ditanyakan ke server.
- **Setelah keluar:** semua cache dihapus. Aplikasinya disimpan lagi saat pengguna masuk kembali.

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
- `scripts/build-service-worker.mjs` membaca hasil `next build`. Build gagal kalau halaman offline, Dashboard, atau
  Portofolio tidak ada di daftarnya.
- `sw.js` harus dijawab tanpa cache yang lama. `next start` sudah mengirim `max-age=0`.
