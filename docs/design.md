# Desain antarmuka

Patokan singkat supaya halaman baru terasa satu keluarga dengan yang sudah ada. Semua warna, ukuran, jarak, dan gerak ada di `apps/web/app/globals.css`; tidak ada nilai mentah di tempat lain.

## Gagasannya

Nama Iuno berasal dari Juno, dewi yang dikaitkan dengan bulan dan uang. Karena itu:

- **Bagian bulan yang terang selalu berarti kemajuan yang nyata**, misalnya dana tujuan yang terkumpul atau langkah onboarding yang selesai. Bulan mengisi dari bawah dan tidak pernah menjadi hiasan. Pengecualiannya halaman login, yang memakai fase bulan malam ini.
- **Langit mengikuti jam di Jakarta** (pagi, siang, sore, malam). Di Dashboard langitnya penuh dan grafik nilai portofolio menjadi permukaan laut. Di halaman lain langit yang sama ada di belakang judul, lebih redup.

## Aturan

| Hal | Aturan |
|---|---|
| Warna hangat (`moonlight`) | Hanya untuk tindakan utama dan kemajuan. Satu tindakan utama per halaman; sisanya `secondary` atau `ghost`. |
| Warna interaktif | `iuno-blue-soft` untuk tautan dan pilihan. Hijau dan merah hanya untuk naik dan turun, selalu bersama tanda atau teks. |
| Huruf | Plus Jakarta Sans, disimpan di proyek. Angka memakai lebar tetap. Kalimat biasa, bukan huruf kapital semua. |
| Hirarki | Judul halaman kecil, data yang menjadi inti halaman besar (`HeroAmount`). |
| Kotak | Hanya untuk bagian yang bisa ditindaklanjuti (`rounded-xl bg-card shadow-lit`). Penjelasan berdiri tanpa kotak, dipisah jarak `gap-12`. |
| Baris teks | Paling panjang sekitar 70 karakter. |
| Gerak | Hanya kalau berarti: kemajuan yang bertambah, pilihan yang berpindah, atau sesuatu yang sedang dikerjakan. Setelan "kurangi animasi" di perangkat dipatuhi. |
| Kontras | Minimal 4,5:1 untuk teks. Di atas langit Dashboard, teks redup dan warna naik turun memakai versi yang lebih terang. |

## Komponen yang dipakai bersama

`PageHeader` untuk bagian atas halaman, `Figure` dan `HeroAmount` untuk angka, `Term` untuk kata yang menjelaskan dirinya sendiri ([daftar istilah](glossary.md)), `RisingMoon` dan `Moon` untuk kemajuan, `NightPanel` dan `PhoneSky` untuk halaman di luar aplikasi, `NightPage` untuk halaman berisi satu pesan, `Segmented` untuk pilihan yang langsung mengubah tampilan, serta `EmptyState`, `ErrorState`, dan `PageSkeleton` untuk kondisi halaman.
