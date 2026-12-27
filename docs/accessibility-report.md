# Laporan aksesibilitas

Audit WCAG 2.2 AA untuk seluruh halaman Iuno, 27 Desember 2026. Diuji pada build produksi dengan API dan database sungguhan di Chromium, memakai akun contoh.

**Hasilnya:** tidak ada pelanggaran axe yang serius atau kritis di 37 halaman, baik saat terisi, kosong, maupun saat API gagal. **Belum diuji:** pembaca layar sungguhan, ponsel sungguhan, serta Firefox dan Safari. Karena itu laporan ini belum menjadi pernyataan bahwa Iuno memenuhi WCAG 2.2 AA.

## Yang diuji

| Uji | Cara | Hasil |
|---|---|---|
| axe, setiap halaman | Terisi pada 1440 dan 320 px, kosong pada 1440 px, API gagal pada 360 px. Termasuk halaman sebelum masuk, halaman 404, dan setiap langkah onboarding | Bersih |
| axe, yang terbuka di atas halaman | 30 keadaan: formulir, panel, menu, filter, tabel grafik, penjelasan istilah, dan pesan galat, pada 1440 dan 320 px | Bersih, kecuali dua hal di [bawah](#yang-dibiarkan) |
| Keyboard | Onboarding, tujuan, transaksi, impor, rekomendasi, keputusan, dan konflik dari awal sampai selesai tanpa mouse, juga dengan isian yang salah | Semua bisa diselesaikan |
| Urutan dan jebakan fokus | Tab melewati setiap halaman pada 1440 dan 360 px | Tidak ada jebakan, dan fokus tidak pernah tertutup penuh |
| Live region | Isi yang diumumkan dibaca dari halaman selama uji keyboard | Langkah, kemajuan, hasil simpan, dan galat diumumkan |
| Kontras | Diukur dari piksel pada empat waktu langit | Teks minimal 4,5:1 |
| Zoom 200% dan 400% | Layar 720 px dan 320 px | Tidak ada halaman yang lebih lebar dari layar |
| Teks diperbesar | Huruf bawaan browser 150% dan 200% pada 360 dan 1440 px, serta jarak huruf WCAG 1.4.12 | Tidak ada teks yang keluar atau terpotong |
| Reduced motion | Animasi yang berjalan dihitung di delapan halaman dan pencarian | Tidak ada yang bergerak |
| Forced colors | Tema gelap dan terang, dilihat dari tangkapan layar | Terbaca |

Test `apps/web/app/accessibility.test.tsx` menjalankan axe pada setiap halaman dalam tiga keadaan yang sama. Halaman baru yang belum didaftarkan di sana membuat test gagal. Test itu berjalan di jsdom, yang tidak menggambar halaman, jadi kontras dan ukuran target tetap harus diperiksa di browser.

## Yang diperbaiki

| Temuan | WCAG | Perbaikan |
|---|---|---|
| Tautan di dalam kalimat hanya dibedakan oleh warna | 1.4.1 | Digarisbawahi |
| Nama tombol untuk pembaca layar berbeda dari tulisannya, misalnya di persetujuan dan daftar model | 2.5.3 | Namanya diawali tulisan yang terlihat |
| Tulisan sumbu grafik di Dashboard 3,9:1 pada siang hari | 1.4.3 | Memakai warna teks redup yang lebih terang |
| Tidak ada cara melewati menu | 2.4.1 | Tautan "Lewati ke isi halaman" |
| Fokus hilang kalau tautan yang membuka halaman ikut hilang | 2.4.3 | Fokus pindah ke isi halaman yang baru |
| Bilah atas dan bawah di ponsel bisa menutupi fokus | 2.4.11 | Ruang gulir disisakan untuk keduanya |
| Halaman depan dan rincian instrumen lebih lebar dari 320 px | 1.4.10 | Isinya membungkus |
| Tata letak tidak ikut menyempit saat huruf diperbesar | 1.4.4 | Breakpoint memakai `rem` |
| Email di menu profil terpotong | 1.4.12 | Pindah baris sebelum tanda @ |
| Tabel yang bisa digeser tidak terjangkau keyboard | 2.1.1 | Komponen `ScrollArea` |
| Tombol, tab, grafik batang, dan tanda pilihan hilang di forced colors | 1.4.11 | Garis tepi dan warna sistem |
| Cahaya bulan di halaman depan menutupi tautan di atasnya, sehingga tidak bisa diklik | bukan WCAG | Cahayanya tidak lagi menangkap klik |

## Yang dibiarkan

- **Menu dan daftar pilihan berada di luar landmark** (axe `region`, sedang). Radix menaruhnya di akhir halaman supaya tidak terpotong. Fokus langsung masuk ke sana, jadi tetap terjangkau.
- **Panel notifikasi menutupi sebagian menu samping** (axe `target-size`, serius, hanya selama panelnya terbuka pada layar lebar). Panel dibuka sendiri oleh pengguna dan Escape menutupnya, lalu menunya kembali berukuran penuh.

## Yang belum diuji

- **Pembaca layar sungguhan:** NVDA di Windows, VoiceOver di macOS dan iOS, dan TalkBack di Android. Yang sudah diperiksa baru nama, peran, dan isi live region di halaman, bukan apa yang benar-benar diucapkan.
- **Ponsel sungguhan**, termasuk huruf besar dari setelan Android dan iOS.
- **Firefox dan Safari**, serta High Contrast Windows di luar emulasi Chromium.
- **Orang yang sehari-hari memakai alat bantu.** Tidak ada uji otomatis yang menggantikannya.

Urutan mencoba dengan pembaca layar: masuk, catat satu transaksi dengan nominal kosong lalu benar, minta rekomendasi sampai hasilnya muncul, simpan keputusan, lalu selesaikan satu konflik. Di setiap langkah, dengarkan apakah judul halaman, galat, dan hasilnya terucap tanpa dicari.
