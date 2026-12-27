# Hapus akun dan masa simpan

Bagaimana data pribadi dihapus: seluruhnya atas permintaan pengguna, dan yang lama sesuai jadwal.

## Menghapus akun

| Endpoint | Fungsi |
|---|---|
| `DELETE /v1/account` | Menjadwalkan penghapusan 7 hari lagi. Login-nya paling lama 10 menit yang lalu |
| `GET /v1/account/deletion` | Jadwal yang sedang berjalan, atau `null`. `needsSignIn` memberi tahu apakah pengguna harus masuk lagi sebelum bisa meminta |
| `DELETE /v1/account/deletion` | Membatalkannya |

Halamannya `/settings/privacy/delete-account`: menjelaskan yang hilang dan yang tersisa, menawarkan ekspor, memastikan login-nya baru, lalu meminta pengguna mengetik HAPUS AKUN. Setelah itu data di perangkat dihapus dan halaman `/account-deletion` menampilkan waktunya beserta nomor bukti. Selama masa tenggang, setiap halaman menampilkan catatan dengan jalan untuk membatalkan.

1. **Diminta.** Semua sesi langsung berakhir, termasuk yang meminta. File [ekspor](export.md) dan pendaftaran notifikasi perangkat ikut hilang, jadi ekspor diunduh dulu sebelum meminta. Meminta lagi tidak menggeser harinya.
2. **Masa tenggang 7 hari.** Pengguna masih bisa masuk, memakai Iuno, dan membatalkan. Masuk saja tidak membatalkan.
3. **Dihapus.** Job `delete_due_accounts` memeriksa setiap jam. Semua data hilang dalam satu transaksi database dan tidak bisa dikembalikan. Setelah itu pendaftaran terbuka lagi untuk `IUNO_OWNER_EMAIL`, dengan akun kosong.

### Yang tersisa

- **Bukti penghapusan** di `account_deletions`: ID acak, waktu diminta, waktu dijadwalkan, dan waktu dihapus. Tidak ada yang menunjuk ke penggunanya. ID-nya sama dengan yang diterima saat meminta, jadi hanya pengguna itu yang tahu bukti itu miliknya.
- **Katalog bersama:** instrumen, harga, aksi korporasi, dan indikator, juga yang dulu ditambahkan pengguna ini. Jejak audit katalog tetap ada tanpa pelakunya.
- **Cadangan database** masih memuat data lama. [`pnpm db:backup`](backup.md) menghapus cadangannya setelah 30 hari; salinan di tempat lain [dihapus sendiri](runbooks/account-deletion.md#cadangan-yang-masih-memuat-akunnya).
- **Penyedia AI** menyimpan yang sudah terkirim menurut [kebijakannya sendiri](ai-providers.md).

## Fungsi penghapusnya

Beberapa tabel tidak bisa diubah atau dihapus karena dijaga trigger, misalnya rekomendasi, keputusan, dan jejak audit. Karena itu penghapusan akun berjalan lewat satu fungsi database, `iuno_purge_account`, dengan dua role:

| Role | Boleh |
|---|---|
| `iuno_purger` | Memiliki fungsinya. Trigger hanya membiarkan role ini lewat. Tidak ada yang bisa menjadi role ini, jadi hanya kode di dalam fungsi itu yang lolos |
| `iuno_worker` | Memanggil fungsi itu, di samping [pekerjaan job lainnya](database-roles.md) |

- Fungsi menolak permintaan yang belum lewat masa tenggangnya, siapa pun yang memanggil. Masa tenggang yang lebih pendek ditolak database.
- API tidak bisa memanggilnya setelah [memakai role-nya sendiri](database-roles.md#peralihan). Sebelum itu API dan job memakai login yang sama, dan job memakai `iuno_worker` dengan `SET LOCAL ROLE`.

**Menambah tabel milik pengguna.** Ikuti juga [hak dan policy tabel baru](database-roles.md#menambah-tabel). Test `account-deletion.integration.test.ts` gagal sampai tabelnya punya baris di `seedEverythingOfUser`.

- Tabel biasa dengan `ON DELETE CASCADE` ke `users` ikut terhapus tanpa perubahan lain.
- Tabel yang tidak bisa diubah, atau yang dirujuk tanpa cascade, perlu migration yang menambahkannya ke `iuno_purge_account`, dengan `GRANT SELECT, DELETE` dan policy `iuno_purge` untuk `iuno_purger`. Fungsinya milik `iuno_purger`, jadi untuk menggantinya ikuti urutan `GRANT` dan `REVOKE` di akhir migration 0032.

## Masa simpan

Job `delete_expired_records` berjalan setiap jam.

| Data | Disimpan | Diatur pengguna |
|---|---|---|
| Transaksi, profil, tujuan, rekomendasi, keputusan, tinjauan, persetujuan, jejak audit | Selama akun ada | Tidak |
| Percakapan Assistant | 90 hari sejak pertanyaan terakhir | Ya |
| Jurnal yang dihapus | 30 hari | Ya |
| Isi perubahan dari perangkat yang sudah selesai | 30 hari | Ya |
| Catatan pemakaian AI | 365 hari | Ya |
| Catatan bahwa ekspor pernah dibuat | 7 hari | Ya |
| File ekspor | 24 jam | Tidak |
| Salinan jawaban API untuk permintaan berulang | 24 jam | Tidak |
| Pratinjau impor yang tidak dilanjutkan | 24 jam | Tidak |
| Sesi dan kode masuk | Sampai kedaluwarsa | Tidak |
| Rujukan bukti dari sinyal perilaku yang dihapus | 400 hari | Tidak |
| Catatan [pemakaian Iuno](observability.md#analitik-produk) | 400 hari | Tidak |
| Jawaban sumber harga | 90 hari | Tidak |
| Job selesai / gagal | 7 / 90 hari | Tidak |

Yang bisa diatur ada di `retentionDays` pada [preferensi](settings.md#masa-simpan). Perubahannya berlaku pada pembersihan berikutnya, paling lama satu jam.
