# Cadangan dan pemulihan

Cadangan berisi seluruh isi database Iuno pada satu saat, terenkripsi dalam satu file. Memulihkannya ke database kosong menghasilkan data yang sama persis, dan perintahnya memeriksa itu sendiri.

## Yang perlu disimpan

Cadangan saja tidak cukup. Simpan ini di luar komputermu, **terpisah dari file cadangannya**, misalnya di pengelola password:

| Yang disimpan | Tanpa ini |
|---|---|
| `BACKUP_ENCRYPTION_KEY` | Cadangan tidak bisa dibuka oleh siapa pun |
| `JOURNAL_ENCRYPTION_KEYS` | Jurnal dan percakapan Assistant tidak bisa dibaca lagi |
| `BETTER_AUTH_SECRET` | Kode TOTP dan kode cadangan login mati, dan semua perangkat keluar |

## Membuat cadangan

Sekali saja, buat kuncinya. Kunci tersimpan di `.env` tanpa ditampilkan:

```bash
pnpm db:create-backup-key
```

Setelah itu, setiap kali:

```bash
pnpm db:backup                  # ke folder backups/ di repository
pnpm db:backup D:\Cadangan      # ke folder lain
```

- **Hanya membaca** database di `DATABASE_MIGRATION_URL`. Iuno boleh tetap dipakai, dan isinya tetap dari satu saat yang sama.
- **File baru bernama setelah lengkap**, jadi cadangan yang terputus tidak terlihat seperti cadangan yang jadi.
- **Cadangan di folder itu dihapus setelah 30 hari**, begitu yang baru berhasil. Ini batas waktu data yang sudah kamu hapus masih tersisa di cadangan. Salinan yang kamu taruh di tempat lain harus kamu hapus sendiri.
- `backups/` tidak ikut ke Git.

**Kapan:** setiap hari, dan sebelum setiap migration. Untuk menjalankannya sendiri setiap pukul 20.00, dengan letak repository-mu:

```bash
# macOS dan Linux, lewat crontab -e
0 20 * * * cd /letak/iuno && pnpm db:backup
# Windows, di Command Prompt
schtasks /create /tn "Cadangan Iuno" /sc daily /st 20:00 /tr "cmd /c cd /d C:\letak\iuno && pnpm db:backup"
```

Kedua jadwal itu belum dicoba. Setelah memasangnya, pastikan file baru muncul keesokan harinya.

## Berlatih

Cadangan yang belum pernah dipulihkan belum tentu bisa dipakai. Lakukan sebulan sekali:

```bash
pnpm db:rehearse-restore backups/iuno-2026-12-27T13-00-00Z.backup
```

File itu dipulihkan ke PostgreSQL sementara di komputermu, lalu dibuang lagi. Database aslinya tidak disentuh. Yang diperiksa:

- setiap baris di setiap tabel sama dengan saat dicadangkan;
- total portofolio bisa dihitung. Bandingkan angkanya dengan Ringkasan;
- setiap rekomendasi dihitung ulang dari snapshot-nya, dan hasilnya sama;
- setiap jurnal bisa dibuka dengan kunci di `.env`.

Tanpa nama file, perintah yang sama memakai akun contoh berisi lima tahun pemakaian. API-nya juga dinyalakan sebelum dan sesudah, lalu jawabannya dibandingkan. Versi kecilnya berjalan di setiap `pnpm check`.

### Kalau latihannya gagal

| Yang tertulis | Artinya |
|---|---|
| Filenya rusak, atau dibuat dengan kunci lain | Coba kunci lama kalau pernah kamu ganti. Kalau bukan itu, buat cadangan baru |
| Versi Iuno yang lebih baru | Perbarui kodenya ke versi saat cadangan dibuat, atau yang lebih baru |
| Ada jurnal yang tidak bisa dibuka | `JOURNAL_ENCRYPTION_KEYS` tidak memuat kunci lamanya |
| Ada rekomendasi yang hasilnya berbeda | Rumusnya berubah sejak itu, lihat [rekonstruksi](recommendations.md#rekonstruksi). Datanya sendiri tetap sama |

## Memulihkan

Pemulihan selalu ke database **baru**, tidak pernah menimpa. Database yang rusak tetap ada sampai kamu yakin.

1. **Hentikan API**, supaya tidak ada yang tertulis ke database lama.
2. Kalau database lamanya masih terjangkau, **cadangkan juga** ke folder lain: `pnpm db:backup rusak`.
3. **Buat project Supabase baru** di Singapura dengan PostgreSQL 17. Isi `DATABASE_RESTORE_URL` di `.env` dengan alamatnya, lewat koneksi langsung atau session pooler (port 5432).
4. **Pulihkan.** Kalau ada satu saja yang tidak cocok, semuanya dibatalkan dan database barunya tetap kosong:

   ```bash
   pnpm db:restore backups/iuno-2026-12-27T13-00-00Z.backup
   ```

5. **Pindahkan alamatnya** di `.env`: isi `DATABASE_URL` dan `DATABASE_MIGRATION_URL` dengan project baru, lalu kosongkan `DATABASE_RESTORE_URL`, `DATABASE_API_URL`, dan `DATABASE_WORKER_URL`.
6. **Jalankan migration dan buat login-nya**, karena cadangan tidak memuat password database:

   ```bash
   pnpm db:migrate
   pnpm db:create-logins
   ```

7. **Di hosting**, ganti `DATABASE_API_URL`, `DATABASE_WORKER_URL`, dan `PRODUCTION_DATABASE_REF`, lalu [rilis lagi](deployment.md#merilis). Di GitHub, ganti `DATABASE_MIGRATION_URL`. Jangan mengganti `BETTER_AUTH_SECRET` dan `JOURNAL_ENCRYPTION_KEYS`.
8. **Nyalakan API**, lalu periksa:
   - [ ] `GET /v1/ready` menjawab 200.
   - [ ] Kamu bisa masuk dengan password yang lama.
   - [ ] Total di Ringkasan sama dengan angka dari latihan.
   - [ ] Satu jurnal bisa dibuka.
   - [ ] Kesehatan sistem menunjukkan pekerjaan baru yang selesai dalam 10 menit.

Yang terjadi setelah cadangan itu dibuat hilang. Catat ulang transaksinya. Permintaan [menghapus akun](runbooks/account-deletion.md#setelah-memulihkan-cadangan), data yang kamu hapus, dan persetujuan yang kamu cabut sesudahnya juga harus diulang.

Hapus project lama setelah semuanya benar.

## Seberapa banyak yang hilang, dan seberapa lama

| | Sasaran | Hasil uji 27 Desember 2026 |
|---|---|---|
| **RPO**, data terbaru yang bisa hilang | 24 jam, dengan cadangan harian | Tidak ada baris yang hilang dari saat cadangan dibuat. Yang sesudahnya hilang |
| **RTO**, lama sampai bisa dipakai lagi | 2 jam | Pemulihan dan pemeriksaannya sekitar 12 detik, lalu menyalakan API 2 detik, di satu komputer. Dengan jeda jaringan 40 ms, akun kecil selesai dalam 36 detik |

Diukur dengan akun contoh: 379.420 baris di 56 tabel, 5.000 transaksi, 150 jurnal, dan 12 rekomendasi. Filenya 21 MB dan dibuat dalam sekitar 3 detik. Setelah pemulihan, jumlah dan isi setiap tabel sama, total portofolio sama, ke-12 rekomendasi menghasilkan keputusan yang sama, dan 24 jawaban API sama.

**Yang belum diukur:** membuat project Supabase, mengisi variabel, dan merilis ulang. Itu pekerjaan tangan, dan sebagian besar dari sasaran 2 jam. Pemulihan ke Supabase sungguhan juga belum pernah dicoba.

## Cadangan bawaan Supabase

Paket project Iuno tidak tercatat di repository. Lihat di dashboard, di Database > Backups. Menurut [dokumentasi](https://supabase.com/docs/guides/platform/backups) dan [harga](https://supabase.com/pricing) Supabase, yang dibaca lewat hasil pencarian pada 27 Desember 2026:

| Paket | Cadangan otomatis | Data yang bisa hilang |
|---|---|---|
| Free | Tidak ada. Supabase menyarankan mengekspor sendiri secara rutin | Sejak cadangan terakhirmu sendiri |
| Pro | Harian, disimpan 7 hari | Sampai 24 jam |
| Team, Enterprise | Harian, disimpan 14 dan sampai 30 hari | Sampai 24 jam |
| Tambahan PITR | Terus-menerus, menggantikan yang harian. Mulai US$100 sebulan untuk 7 hari | 2 menit |

`pnpm db:backup` tetap diperlukan di semua paket, karena cadangan bawaan tinggal di akun yang sama dengan databasenya. Untuk Iuno yang dipakai satu orang, cadangan harian sudah cukup.

Kalau kamu memakai cadangan bawaan, langkah 5 sampai 8 di atas tetap berlaku untuk project barunya.

## Isi filenya

Tabelnya dibuat oleh migration, bukan disalin, jadi cadangan hanya memuat barisnya. Cadangan dari versi lama dipulihkan dengan migration sampai versi itu, dan `pnpm db:migrate` melanjutkannya.

```text
IUNO-BACKUP-1, garam 32 byte, isi terenkripsi, tanda pengenal 16 byte
isi = gzip( waktu dan versi, lalu tiap tabel dengan barisnya, lalu jumlah dan sidik jari tiap tabel )
```

Enkripsinya AES-256-GCM dengan kunci turunan yang berbeda di setiap file. File yang diubah, terpotong, atau dibuka dengan kunci lain ditolak sebelum satu baris pun sampai ke database.
