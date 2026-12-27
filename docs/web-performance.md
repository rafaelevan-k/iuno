# Kecepatan halaman web

Ringkasan harus terbaca dalam 2,5 detik di ponsel biasa. Halaman ini memuat cara mengukurnya, hasilnya, dan apa yang
membuatnya cepat. Ini tentang kecepatan aplikasi; hitungan kinerja portofolio ada di [performance.md](performance.md).

## Profil uji

| Bagian | Isi |
|---|---|
| Build | `next build`, dijalankan dengan `next start` dan API sungguhan |
| Jaringan "4G" | HTTP/2 dengan TLS, 9 Mbps, waktu bolak-balik 170 ms, sambungan baru |
| Jaringan "4G lambat" | Sama, tetapi 1,6 Mbps dan 150 ms |
| Ponsel | Layar 390 × 780, CPU diperlambat 4 kali. Hasilnya setara indeks 430–480 di skala Lighthouse, yang menyebut 125–800 sebagai ponsel menengah |
| Kunjungan | Pertama kali, tanpa cache dan tanpa service worker, akun dengan portofolio dan satu tujuan |

Versi sebelum dan sesudah diukur bergantian, supaya beban mesin uji memengaruhi keduanya sama besar. LCP adalah saat
nilai portofolio terlihat. p75 berarti tiga dari empat kunjungan lebih cepat dari angka itu.

## Hasil Ringkasan (27 Desember 2026)

| Kunjungan | Sebelum | Sesudah |
|---|---|---|
| 4G, pertama kali: LCP median / p75 | 2.644 / 3.020 ms | **2.200 / 2.400 ms** |
| 4G, berikutnya dengan service worker: LCP median / p75 | 2.244 / 2.612 ms | 1.108 / 1.220 ms |
| 4G lambat, pertama kali: LCP median / p75 | 4.464 / 4.468 ms | 3.720 / 3.776 ms |
| Pergeseran tata letak (CLS) | 0,059 | 0,004 |
| JavaScript yang dibutuhkan untuk membuka halaman | 383 KB | 318 KB |

- Angkanya naik turun sampai sekitar 10% mengikuti beban mesin. Pada satu putaran saat mesin sibuk, p75 "sesudah" pernah
  2.584 ms sementara "sebelum" 3.164 ms. Jaraknya ke batas 2,5 detik jadi tipis, bukan longgar.
- **4G lambat belum mencapai 2,5 detik** pada kunjungan pertama. Lighthouse memakai simulasi seperti itu, jadi nilai
  performanya untuk Ringkasan sekitar 55 di ponsel (LCP 5–6 detik) dan 97 di desktop. Aksesibilitas, praktik terbaik,
  dan SEO bernilai 100.
- Semua 41 alamat diperiksa pada lebar 390 dan 1440 px dengan jawaban API yang sengaja diperlambat. Tidak ada yang
  bergeser 0,01 atau lebih. Sebelumnya ada 14.
- Semua ini simulasi. Ponsel sungguhan dan pengguna sungguhan belum diukur.

## Yang membuatnya cepat

- **Data diminta sebelum JavaScript siap.** HTML Ringkasan memuat skrip kecil yang langsung meminta lima jawaban pertama
  (`lib/api/early.ts`). Halaman tinggal mengambilnya. Test gagal kalau halaman meminta hal lain.
- **Yang di atas didahulukan.** Kode untuk bagian di bawah nilai portofolio (`features/dashboard/parts.tsx`) dan grafik
  berjalan belakangan.
- **Yang tidak perlu untuk tampil dimuat belakangan:** penyimpanan di perangkat (`lib/offline/storage.ts`), serta kode
  passkey dan login (`lib/auth/client.ts`), yang hanya dipakai halaman login dan Keamanan.
- **Tidak ada yang digambar ulang terus-menerus.** Kerangka tunggu hanya mengubah `opacity`.

## Aturan saat menambah halaman

- **Kerangka setinggi isinya.** Pakai `SkeletonText` untuk teks: beri contoh sepanjang teks aslinya, dan baris yang terlipat
  ikut terhitung.
- **Beberapa jawaban, satu kali tampil.** Kalau ada bagian yang muncul di atas bagian lain, pakai `useIsLoading` supaya semuanya
  tampil bersama. Permintaan yang gagal tidak ditunggu.
- **Data yang bisa ada sebelum React siap** memakai `usePageQuery`, supaya halaman tetap cocok dengan HTML-nya.
- **Pustaka besar** dimuat dengan `import()` saat dibutuhkan.

## Batas ukuran

`pnpm build` gagal kalau JavaScript sebuah halaman melewati batas di `apps/web/scripts/check-bundle-size.mjs`, jadi CI juga
gagal. Angkanya setelah dikompres:

| Halaman | Sekarang | Batas |
|---|---|---|
| Ringkasan | 318 KB | 330 KB |
| Login | 263 KB | 275 KB |
| Halaman depan | 209 KB | 220 KB |
| Halaman lain, yang terbesar onboarding | 374 KB | 385 KB |

Untuk mencari penyebabnya, jalankan `pnpm exec next analyze` di `apps/web`. Batas hanya dinaikkan dengan sengaja, dan
alasannya ditulis di sini.
