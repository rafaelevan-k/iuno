# Penghapusan akun

Alur biasanya ada di [hapus akun](../account-deletion.md): diminta di Pengaturan > Privasi, menunggu 7 hari, lalu dihapus oleh pekerjaan yang berjalan setiap jam.

## Gejala

- Masa tunggunya sudah lewat, tetapi akunnya masih bisa dipakai.
- Akun yang sudah dihapus muncul lagi setelah cadangan dipulihkan.
- Ada yang meminta bukti bahwa datanya sudah dihapus.

## Pemeriksaan

Permintaan yang belum selesai. `terlambat` berarti sudah waktunya:

```sql
select id, requested_at, scheduled_for, scheduled_for < now() as terlambat
from account_deletions
where deleted_at is null
order by scheduled_for;
```

Apakah pekerjaannya berjalan:

```sql
select status, attempts, error_code, created_at, finished_at, trace_id
from jobs
where type = 'delete_due_accounts'
order by created_at desc
limit 5;
```

## Tindakan

| Keadaan | Yang dilakukan |
|---|---|
| Terlambat, dan pekerjaannya tidak ada atau terlambat | Ikuti [job macet](stuck-jobs.md) |
| Terlambat, dan pekerjaannya `dead` | Tidak ada yang terhapus sebagian, karena semuanya satu transaksi. Kode `23503` berarti ada tabel baru yang belum ikut dihapus: tambahkan ke `iuno_purge_account` lewat migration, seperti dijelaskan di [fungsi penghapusnya](../account-deletion.md#fungsi-penghapusnya). Lalu tekan **Coba lagi** |
| Pemiliknya berubah pikiran | Selama belum lewat, ia masuk lalu membatalkannya sendiri |
| Harus lebih cepat dari 7 hari | Tidak bisa, dan database menolaknya. Masa tunggu itu melindungi dari orang yang memakai sesimu |

Jangan menghapus baris sendiri lewat SQL. Rekomendasi dan jejak audit dilindungi, jadi penghapusannya berhenti di tengah.

### Setelah memulihkan cadangan

Cadangan dari sebelum penghapusan memuat akunnya lagi, tanpa permintaannya. Masuk, lalu minta penghapusan lagi. Kalau cadangannya dibuat selama masa tunggu, permintaannya ikut kembali dan dijalankan sendiri.

### Cadangan yang masih memuat akunnya

`pnpm db:backup` menghapus cadangan yang lebih lama dari 30 hari. Kalau tidak ingin menunggu, hapus sendiri semua cadangan dari sebelum penghapusan, termasuk salinannya, setelah membuat yang baru. Cadangan bawaan Supabase hilang menurut [masa simpan paketnya](../backup.md#cadangan-bawaan-supabase).

## Verifikasi

Bukti penghapusan. ID-nya sama dengan nomor bukti yang diterima saat meminta, dan `user_id` harus kosong:

```sql
select id, user_id, requested_at, deleted_at
from account_deletions
where deleted_at is not null
order by deleted_at desc
limit 10;
```

Tidak ada akun yang tersisa, kecuali yang mendaftar setelahnya:

```sql
select (select count(*) from users) as pengguna, (select count(*) from auth_users) as login, (select count(*) from transactions) as transaksi;
```
