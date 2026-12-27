# Role database

API, job, dan migration masuk ke database sebagai tiga pengguna berbeda. Kalau salah satunya bocor, yang bisa dilakukan terbatas pada tugasnya.

| Role | Dipakai | Boleh | Alamatnya |
|---|---|---|---|
| `postgres` di Supabase | Migration dan perintah pemeliharaan | Semuanya | `DATABASE_MIGRATION_URL`, `DATABASE_URL` |
| `iuno_api` | Permintaan dari browser | Data pengguna yang sedang masuk, dan katalog bersama | `DATABASE_API_URL` |
| `iuno_worker` | Job | Data semua pengguna, tanpa rahasia untuk masuk | `DATABASE_WORKER_URL` |
| `iuno_purger` | Fungsi penghapus akun | Lihat [hapus akun](account-deletion.md#fungsi-penghapusnya) | Tidak bisa dipakai masuk |

Tidak satu pun dari `iuno_api` dan `iuno_worker` bisa mengubah skema, melewati RLS, atau menjadi role lain. Hak setiap tabel tertulis dalam satu daftar di migration `0034_least_privilege_roles.sql`.

## Cara baris dibatasi

- **API menyebut penggunanya di awal setiap transaksi** dengan `SET LOCAL app.user_id`. Policy `iuno_api_reach` hanya memperlihatkan baris pengguna itu. Tanpa pengguna, tidak ada data siapa pun yang terlihat, kecuali yang dibutuhkan untuk masuk.
- **Kode tetap menyebut pengguna di setiap query.** RLS adalah lapisan kedua, bukan penggantinya. Test yang mencoba ID milik orang lain berjalan dua kali, sekali tanpa RLS.
- **Job melihat semua baris** lewat policy `iuno_worker_all`, karena bekerja untuk semua pengguna. Kolom password, token, kunci, dan TOTP tidak bisa dibacanya.
- **Tiga pertanyaan tentang data orang lain** dijawab fungsi yang hanya memberi ya atau tidak, atau melakukan satu hal: `iuno_is_id_taken`, `iuno_is_instrument_used_by_others`, dan `iuno_release_push_endpoint`.

Pemilik tabel tidak tunduk pada RLS. Selama semuanya masih memakai `DATABASE_URL`, policy itu belum menahan apa pun.

## Peralihan

Migration hanya menyiapkan role-nya. **Tidak ada yang berubah sampai kamu mengisi kedua alamat baru.**

1. **Buat cadangan** dengan [`pnpm db:backup`](backup.md).
2. **Jalankan `pnpm db:migrate`.** API yang sedang berjalan tidak terganggu.
3. **Jalankan `pnpm db:create-logins`.** Perintah ini membuat password acak untuk kedua role, mencoba keduanya, lalu menyimpan alamatnya di `.env` tanpa menampilkannya. Kalau salah satu gagal atau haknya berlebihan, keduanya dimatikan lagi dan `.env` tidak berubah.
4. **Jalankan ulang API**, lalu periksa seperti di bawah.
5. **Di hosting**, isi `DATABASE_API_URL` dan `DATABASE_WORKER_URL` dengan nilai yang sama sebagai rahasia, lalu hapus `DATABASE_URL` dan `DATABASE_MIGRATION_URL` dari sana. Server tidak membutuhkannya lagi. Perintah pemeliharaan dijalankan dari komputermu.

### Yang diperiksa

- [ ] `GET /v1/ready` menjawab 200.
- [ ] Keluar lalu masuk lagi berhasil.
- [ ] Ringkasan menampilkan portofoliomu, dan satu transaksi percobaan bisa disimpan lalu dibatalkan.
- [ ] Halaman Kesehatan sistem menunjukkan job baru yang selesai.
- [ ] Query ini di SQL Editor Supabase menunjukkan `false` untuk `rolsuper` dan `rolbypassrls`:

```sql
select rolname, rolcanlogin, rolsuper, rolbypassrls from pg_roles where rolname like 'iuno_%';
```

Kesalahan hak terlihat sebagai kode `42501` di log.

### Kembali seperti semula

Kosongkan `DATABASE_API_URL` dan `DATABASE_WORKER_URL`, pastikan `DATABASE_URL` terisi, lalu jalankan ulang API. Tidak ada data yang perlu dikembalikan. Untuk mematikan login-nya juga:

```sql
alter role iuno_api with nologin password null;
alter role iuno_worker with nologin password null;
```

## Menambah tabel

Tabel baru tidak bisa dipakai API dan job sampai haknya diberikan. Di migration yang sama:

1. Nyalakan RLS dan cabut akses `anon` serta `authenticated`.
2. Beri `iuno_api` dan `iuno_worker` hak yang benar-benar dipakai saja.
3. Buat policy `iuno_api_reach` untuk baris yang boleh dicapai API, dan `iuno_worker_all` kalau job memakainya. Contohnya di migration 0034.

Test `packages/db/src/roles.integration.test.ts` gagal kalau tabel punya hak tanpa policy, atau tidak dipakai siapa pun. Untuk tabel milik pengguna, ikuti juga [hapus akun](account-deletion.md#fungsi-penghapusnya) dan [ekspor](export.md).

Test API memakai role yang sama dengan produksi: `database.forUser(id)` untuk API, `database.api` sebelum masuk, dan `database.worker` untuk job. `database.db` adalah pemilik, hanya untuk menyiapkan data.

## Yang belum dicoba

Peralihan ini sudah dicoba di PostgreSQL 17 biasa, belum di Supabase. Yang berbeda di sana adalah pooler-nya, yang meminta nama `iuno_api.<project-ref>`; perintahnya sudah menulis nama itu.
