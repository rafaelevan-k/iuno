# Jurnal

Jurnal di `/v1/journal` mencatat alasanmu, bukan cuma transaksinya: tesis, ekspektasi, perasaan, dan tanggal untuk menengoknya lagi. Kodenya ada di `apps/api/src/journal`. Keputusan atas rekomendasi dicatat terpisah, lihat [rekomendasi](recommendations.md#keputusanmu).

## Isi satu entri

| Isian | Wajib | Terenkripsi |
|---|---|---|
| `thesis` | Ya | Ya |
| `expectation` | Tidak | Ya |
| `emotion` | Tidak | Ya |
| `reviewOn` | Tidak | Tidak |
| `instrumentId`, `transactionId`, `recommendationId` | Tidak | Tidak |
| `aiAllowed` | Tidak, bawaannya `false` | Tidak |

- **Yang tidak dienkripsi** dipakai database untuk mencari dan mengurutkan. Orang yang bisa membaca database tahu kapan kamu menulis dan entri itu tentang instrumen apa, tetapi tidak tahu isinya.
- **Mengubah entri** mengganti seluruh isinya. Isian yang tidak dikirim menjadi kosong, dan izin AI yang tidak dikirim berarti dicabut.
- **Izin AI** berlaku per entri dan tidak pernah aktif sendiri. Entri baru boleh dibaca AI kalau izin ini dan persetujuan `ai_journal_processing` sama-sama ada.
- **Jawaban untuk perubahan** hanya berisi ID dan versi. Jawaban itu disimpan 24 jam supaya permintaan bisa diulang dengan aman, jadi isinya tidak boleh ikut.
- **`reviewOn`** menjadwalkan [tinjauan keputusan](reviews.md). Mengisi atau menunda tinjauan itu ikut mengubah tanggal dan versi entrinya.
- **[Sinyal perilaku](behavior.md)** memakai perasaan yang kamu pilih, dan apakah sebuah instrumen punya entri. Isi entri tidak dibaca. Kalau tidak mau, matikan sinyalnya di Pengaturan.
- **Pencarian teks dan perasaan** membuka entri satu per satu di server, karena database tidak bisa membacanya. Pencarian ini makin lama kalau jurnalnya makin panjang.

## Di web

Halamannya adalah tab pertama di `/behavior`, dengan pencarian serta filter perasaan dan instrumen. `/behavior?entry=<id>` langsung membuka satu entri. Yang sudah waktunya ditinjau ada di tab Tinjauan. Kodenya ada di `apps/web/features/journal`.

- **Draf** tersimpan di perangkat setiap kali kamu mengetik, jadi tidak hilang kalau tab tertutup atau sesi habis. Ada satu draf untuk entri baru dan satu untuk tiap entri yang sedang diubah. Drafnya terenkripsi, dengan batas yang dijelaskan di [offline.md](offline.md#enkripsinya-dan-batasnya). Draf hilang saat disimpan, dibuang, atau kamu keluar dari akun.
- **Izin AI tidak ikut pulih dari draf** entri baru. Kalau izinnya dicabut dari tempat lain selagi kamu menulis, izin itu juga tidak menyala lagi.
- **Entri yang diubah dari tempat lain** tidak tertimpa diam-diam. Formulirnya menampilkan isi terbaru, lalu kamu memilih memakainya atau melanjutkan tulisanmu.

## Menghapus

Entri yang dihapus langsung hilang dari daftar dan bisa dikembalikan lewat `POST /v1/journal/:id/restore`. Setelah masa simpan `deletedJournals` di [Pengaturan](settings.md#masa-simpan) lewat, entri itu dihapus permanen oleh job yang berjalan tiap jam.

## Enkripsi

Kunci ini juga dipakai untuk [percakapan Assistant](assistant.md#penyimpanan), pelajaran di [tinjauan keputusan](reviews.md), dan isi jurnal yang dikirim perangkat lewat [sinkronisasi](sync.md#yang-disimpan).

Setiap teks dienkripsi dengan AES-256-GCM sebelum sampai ke database. Database menolak teks yang tidak berbentuk hasil enkripsi.

- **Terikat pada tempatnya:** teks yang dipindah ke entri, pengguna, atau isian lain tidak bisa dibuka, begitu juga teks yang diubah.
- **Panjangnya disamarkan** per 32 byte, supaya panjang teks tidak membocorkan perasaan yang dipilih.
- **Tanpa kunci, jurnal dan Assistant mati.** API menjawab 503 `JOURNAL_UNAVAILABLE` atau `ASSISTANT_UNAVAILABLE`, dan tidak pernah menyimpan teks yang bisa dibaca sebagai gantinya.

### Memasang kunci

Buat kunci, lalu isikan hasilnya ke `JOURNAL_ENCRYPTION_KEYS` di `.env`:

```bash
node -e "console.log('1:' + require('crypto').randomBytes(32).toString('base64url'))"
```

**Simpan salinannya di luar komputer ini, misalnya di pengelola password.** Kalau kuncinya hilang, jurnal, pelajaran, dan percakapanmu tidak bisa dibuka lagi oleh siapa pun. Simpan terpisah dari [cadangan database](backup.md), karena keduanya bersama-sama cukup untuk membaca jurnalmu.

### Mengganti kunci

1. Buat kunci baru dengan nomor versi yang lebih tinggi. Tambahkan di samping yang lama: `JOURNAL_ENCRYPTION_KEYS=1:KUNCI_LAMA,2:KUNCI_BARU`.
2. Jalankan ulang API. Tulisan baru memakai versi 2, dan yang lama tetap bisa dibuka.
3. Enkripsi ulang yang lama dengan `pnpm journal:replace-key`, termasuk percakapan Assistant dan pelajaran dari tinjauan. Perintah ini boleh dihentikan dan diulang kapan saja.
4. Setelah perintah itu menyatakan semuanya memakai versi 2, hapus kunci lama dari `JOURNAL_ENCRYPTION_KEYS` dan jalankan ulang API. Simpan kunci lama selama cadangan database yang memakainya masih ada.

File [ekspor](export.md) tidak ikut dienkripsi ulang. Yang memakai kunci lama menjadi kedaluwarsa begitu kuncinya dihapus; buat ekspor baru kalau perlu.

Mengganti kunci tidak mengubah versi maupun waktu ubah entri, karena isinya tetap sama.
