# Sinkronisasi perangkat

Transaksi dan jurnal bisa diubah tanpa koneksi. Perangkat mengirim perubahannya belakangan, dan server memastikan setiap perubahan masuk tepat satu kali. Kontraknya ada di `packages/contracts/src/sync.ts`.

## Mengirim perubahan

`POST /v1/sync/batch` menerima 1 sampai 10 operasi, sebaiknya dalam urutan dibuatnya. Jawabannya selalu satu hasil per operasi, dan satu operasi yang gagal tidak menahan yang lain.

| Bagian operasi | Isi |
| --- | --- |
| `id` | UUID yang dibuat perangkat satu kali per perubahan. Mengirimnya lagi tidak pernah menerapkannya lagi. |
| `entity`, `entityId` | `transaction` atau `journal_entry`, dan ID datanya. Untuk data baru, perangkat yang membuat ID-nya. |
| `operation` | `create`, `update`, atau `delete`. |
| `base` | Wajib untuk `update` dan `delete`: apa yang dilihat pengguna sebelum mengubah. `version` adalah versi dari server. `operationId` dipakai kalau perubahan ini melanjutkan operasi lain yang belum dijawab server. `update` juga menyertakan isi lamanya di `data`. |
| `data` | Isi lengkap yang baru, sama seperti pada alamat API biasa. |

Setiap perubahan lewat layanan yang sama dengan alamat API biasa, jadi aturannya sama. Perubahan dan catatan hasilnya disimpan dalam satu transaksi database: kalau koneksi putus di tengah, kirim ulang batch yang sama.

## Hasil

| `status` | Artinya | Yang dilakukan perangkat |
| --- | --- | --- |
| `completed` | Tersimpan. `outcome` menyebutkan caranya: `applied` persis seperti yang dikirim, `merged` digabung dengan perubahan dari tempat lain, `server_kept` dan `custom` dari pilihan pengguna. | Simpan `entityId` dan `version`-nya, lalu hapus dari antrean. |
| `conflict` | Tidak ada yang berubah. Kedua versi disimpan di server sampai pengguna memilih. | Tampilkan di layar konflik. Operasi untuk data lain tetap jalan. |
| `failed` | Tidak ada yang berubah. `code`, `message`, dan `issues` menjelaskan sebabnya. | Kalau `retry` benar, kirim lagi nanti. Kalau tidak, kembalikan ke pengguna sebagai draf. Setelah dikoreksi, `id` yang sama boleh dipakai lagi. |
| `waiting` | Operasi yang disebut di `waitingFor` belum selesai. | Kirim lagi setelah operasi itu selesai. |

## Kapan menjadi konflik

- **Transaksi** tidak pernah digabung. Kalau versinya sudah berbeda, pengguna selalu memilih, kecuali kedua sisi ternyata sudah sama persis.
- **Jurnal** digabung per kolom. Kolom yang hanya diubah di satu sisi mengikuti sisi itu. Kolom yang diubah berbeda di kedua sisi menjadi konflik.
- **Dihapus di satu sisi dan diubah di sisi lain** selalu menjadi konflik, untuk keduanya. Dihapus di kedua sisi bukan konflik.

`GET /v1/sync/conflicts` menampilkan versi perangkat, versi awal, dan versi server. `null` berarti dihapus di sisi itu.

`POST /v1/sync/conflicts/:id/resolve` menerima `device`, `server`, atau `custom` dengan isi baru, beserta `serverVersion` yang dilihat pengguna saat memilih. Kalau server sudah berubah lagi, jawabannya 412 dan pengguna memilih ulang. Transaksi yang sudah dibatalkan di server tetap dibatalkan: memilih versi perangkat mencatatnya sebagai transaksi baru dengan ID baru.

`POST /v1/sync/conflicts/:id/preview` menerima isi yang sama untuk transaksi, dan memberi kas, unit, dan modal sebelum dan sesudah pilihan itu. Perhitungannya memakai jalur yang sama dengan `resolve` lalu dibatalkan, jadi tidak ada yang tersimpan. Pilihan yang akan ditolak ditolak dengan alasan yang sama.

## Layar konflik

`/sync` menampilkan semua konflik di server, juga yang ditinggalkan perangkat lain. Memilih butuh koneksi, karena versi yang lain hanya ada di server. Halaman `/sync/conflicts/:id` membandingkan versi perangkat, server, dan semula per isian.

- **Transaksi:** pakai satu versi, atau "Ubah manual" yang membuka formulir transaksi berisi versi perangkat. Tidak ada gabungan, karena transaksinya hanya terjadi dengan satu cara.
- **Jurnal:** hanya isian yang diubah berbeda di kedua sisi yang ditanyakan. Tesis dan ekspektasi bisa disimpan keduanya selama masih muat. Sisanya digabung otomatis dan ditampilkan sebagai informasi, dengan `mergeChange` yang sama seperti di server.
- **Kedua versi ternyata sama:** cukup dikonfirmasi.
- **Server berubah lagi saat halaman terbuka:** perbandingannya diperbarui dan pilihan sebelumnya dikosongkan. Isian di "Ubah manual" tetap ada.

## Mengambil perubahan

`GET /v1/sync/changes` memberi semua yang berubah sejak `cursor` terakhir, yang paling lama berubah lebih dulu. Data yang berubah dua kali hanya muncul sekali. Data yang dihapus muncul sebagai `deleted`, juga lama setelah isinya dihapus permanen.

- Tanpa `cursor`, semuanya diberikan dari awal.
- `cursor` selalu ada di jawaban. Simpan untuk permintaan berikutnya.
- Jawaban `INVALID_CURSOR` berarti salinan di perangkat tidak bisa dilanjutkan, misalnya karena database dipulihkan dari cadangan. Hapus salinannya dan mulai tanpa `cursor`. Antrean yang belum terkirim jangan ikut dihapus.

Urutannya dicatat oleh database lewat trigger di tabel `sync_changes`, bukan dari jam, jadi perubahan yang tersimpan bersamaan tidak terlewat.

## Yang disimpan

- Isi operasi tentang jurnal dienkripsi dengan kunci jurnal, dan ikut dienkripsi ulang saat kuncinya diganti.
- Isi operasi yang selesai dihapus setelah masa simpan `syncPayloads` di [pengaturan](settings.md), bawaannya 30 hari. Catatan bahwa operasi itu pernah masuk tetap ada, supaya tidak pernah diterapkan dua kali.
- Operasi yang gagal tidak menyimpan isinya, dan catatannya hilang setelah masa simpan yang sama.
- Konflik yang belum diselesaikan tidak pernah dihapus otomatis.
