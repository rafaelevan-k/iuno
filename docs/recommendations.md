# Rekomendasi

Halaman ini menjelaskan bagaimana satu permintaan menjadi satu keputusan. Semuanya dihitung dengan aturan tetap, tanpa AI. Keputusannya ada di `packages/domain/src/recommendation`, sedangkan penjelasan dan penyimpanannya di `apps/api/src/recommendations`. Test memastikan angka di halaman ini sama dengan kodenya.

Aturan di sini adalah keputusan produk Iuno dan belum ditinjau ahli keuangan. Iuno tidak pernah membeli apa pun untukmu.

## Alurnya

1. `POST /v1/recommendation-requests` memeriksa kelengkapan profil dan menyimpan permintaan. Jawabannya 202 dengan ID job.
2. Job membaca semua data pada satu saat, lalu membekukannya sebagai *snapshot* yang tidak bisa diubah.
   Sebelum itu, [sinyal perilaku](behavior.md) dicari ulang. Kalau pencariannya gagal, yang dipakai adalah sinyal yang sudah ada.
3. Dari snapshot itu, kandidat [diperiksa kelayakannya](eligibility.md), [diberi skor](scoring.md), dan [uangnya dibagi](allocation.md).
4. Aksi dipilih, penjelasannya disusun, dan semuanya disimpan dalam satu transaksi database: rekomendasi, kandidat, alokasi, fakta, dan tautan antara fakta dan kalimatnya.
5. Hasilnya diperiksa sebelum diterbitkan: aksinya cocok dengan pembeliannya, semua yang disebut lolos kelayakan, dan jumlah uangnya pas. Hasil yang bertentangan tidak pernah tampil.

Mengulang job tidak membuat rekomendasi kedua. Percobaan berikutnya memakai snapshot yang sudah ada, dan hanya yang pertama selesai yang diterbitkan. Setelah 3 percobaan gagal, permintaannya berstatus `failed`.

## Progres

Setiap tahap yang dimulai disimpan sebagai event bernomor urut di `recommendation_job_events`. Event hanya menyebut tahapnya, tidak pernah isi hasilnya.

| Event | Arti | Status job |
|---|---|---|
| `stage` | Tahap `data`, `eligibility`, `scoring`, atau `allocation` dimulai | `evaluating` |
| `stage` | Tahap `explanation` dimulai | `synthesizing` |
| `stage` | Tahap `validation` dimulai | `validating` |
| `retrying` | Percobaan gagal, yang berikutnya dimulai sendiri dari `data` | `pending` |
| `completed` | Rekomendasinya terbit | `completed` |
| `failed` | Tidak dicoba lagi; `reason` berisi `timeout` atau `error` | `failed` |
| `cancelled` | Dibatalkan pengguna | `cancelled` |

- **Aliran:** `GET /v1/recommendation-jobs/:id/events` mengirim event sebagai SSE. Koneksi ditutup setelah event terakhir, atau setelah 50 detik supaya tidak melewati batas durasi fungsi serverless. Klien menyambung lagi dengan `Last-Event-ID` dan tidak kehilangan apa pun. Jawaban 204 berarti tidak ada lagi yang perlu ditunggu.
- **Polling:** `GET /v1/recommendation-jobs/:id` berisi semua event yang sama.
- **Di web:** halaman status memakai aliran itu, dan mengecek ulang tiap 10 detik kalau-kalau ada proxy yang menahannya. Kalau alirannya ditolak atau putus tiga kali berturut-turut, web beralih ke polling tiap 1,5 detik. Permintaan yang ditinggal ke halaman lain tetap diikuti selama Iuno terbuka, lalu ada pemberitahuan saat selesai atau gagal.
- **Batal:** `POST /v1/recommendation-jobs/:id/cancel`. Pekerjaan berhenti sebelum tahap berikutnya, dan rekomendasi yang dibatalkan tidak pernah terbit. Job yang sudah selesai tetap seperti semula.
- **Coba lagi:** `POST /v1/recommendation-jobs/:id/retry` membuat permintaan baru dengan isian yang sama, tetapi profil dan harga terbaru. Hanya untuk yang gagal atau dibatalkan.

### Batas waktu

| Bagian | Batas |
|---|---|
| `data` | 30 detik |
| `eligibility`, `scoring`, `allocation`, `validation` | 15 detik per tahap |
| `explanation` | 90 detik |
| Satu percobaan | 3 menit |
| Semua percobaan sejak diminta | 10 menit |

## Yang harus lengkap dulu

Persetujuan privasi dan batasan Iuno, kondisi keuangan, profil risiko, dan paling sedikit satu tujuan aktif. Profil risiko yang [perlu dinilai ulang](risk-profile.md) juga menahan permintaan. Semua yang kurang disebut sekaligus dengan kode `PROFILE_INCOMPLETE`.

Formulir di `/recommendations/new` menghitung [uang yang bisa diinvestasikan](eligibility.md) dengan aturan yang sama selagi kamu mengisi. Nominal di atas budget bulanan hanya diperingatkan, sedangkan nominal di atas kas bebas ditolak. Kas bebas selalu kosong di awal, karena harus kamu konfirmasi setiap kali.

Tanpa tujuan tertentu, target semua tujuan aktif digabung dan ditimbang menurut nominalnya. Uangnya dianggap dibutuhkan pada tanggal tujuan, menurut jangka waktu yang kamu isi, atau menurut jawaban kuesioner. Kalau kamu mengisi tujuan dan jangka waktu, yang dipakai adalah yang lebih awal.

## Aksi

Diperiksa dari atas ke bawah; yang pertama cocok dipakai.

| Aksi | Kapan | Ditinjau lagi |
|---|---|---|
| `CONSIDER_BUY` | Ada pembelian yang lolos semua batas dan datanya cukup | 3 bulan |
| `WATCH` | Ada yang cocok, tetapi datanya terlalu sedikit untuk membeli | 1 bulan |
| `ACCUMULATE_CASH` | Dana darurat didahulukan, atau pembelian terdekat terjangkau dengan menabung | 3 bulan |
| `REVIEW` | [Sinyal perilaku](behavior.md) menahan paling sedikit satu kandidat, dan tidak ada yang bisa dibeli | 1 bulan |
| `INSUFFICIENT_DATA` | Tidak ada kandidat yang bisa dinilai karena datanya kurang | 1 bulan |
| `REVIEW` | Tidak ada pembelian, dan ada kepemilikan yang melanggar batas atau pokoknya sudah kembali | 1 bulan |
| `WATCH` | Ada yang cocok, tetapi menabungnya lebih lama dari batas rencana | 1 bulan |
| `HOLD` | Target tercapai, targetnya tidak punya tempat, atau tidak ada yang lolos | 3 bulan |

Kepemilikan yang perlu ditinjau disebut di penjelasan apa pun aksinya. Tinjauan bisa lebih awal kalau tabungannya cukup sebelum itu.

## Kepercayaan

Kepercayaan menunjukkan kelengkapan data, bukan peluang untung. Nilai awalnya `high`, lalu turun ke yang terendah dari yang berlaku:

| Alasan | Paling tinggi | Arti |
|---|---|---|
| `score_incomplete` | menurut skornya | Sebagian [data skor](scoring.md) instrumen yang dipilih tidak ada |
| `price_flagged` | `medium` | Harganya berubah tidak biasa |
| `candidates_unjudged` | `medium` | Tidak membeli, padahal ada kandidat yang belum bisa dinilai. `low` untuk `INSUFFICIENT_DATA` |
| `holdings_without_price` | `medium` | Ada kepemilikan tanpa harga terbaru |
| `cash_incomplete` | `medium` | Catatan setoran kurang |
| `baseline_old` | `medium` | Kondisi keuangan lebih lama dari 12 bulan |
| `complete` | `high` | Tidak ada yang kurang |

## Penjelasan

Kalimatnya berasal dari templat dan tidak menambah angka sendiri. Kalau kamu mengizinkan AI, kalimat itu ditulis ulang oleh model setelah keputusannya jadi. Model tidak bisa mengubah aksi, nominal, unit, atau keyakinan: jawaban yang tidak cocok dengan datanya dibuang, dan templatnya yang dipakai. Kalau pembeliannya ditahan karena sinyal perilaku, AI tidak dipakai sama sekali, karena alasannya tidak dikirim ke siapa pun. Halaman detail menyebut siapa yang menulisnya dan, kalau bukan AI, kenapa. Aturannya ada di [ai.md](ai.md).

Setiap angka punya fakta dengan nilai lengkap, waktu, versi rumus, dan sumber harganya. Di kalimat, skor dibulatkan ke 1 desimal dan penurunan harga ke 2 desimal.

- **Istilah:** nama fakta, komponen skor, ukuran, dan batas ada di `packages/contracts/src/recommendation-terms.ts`. Rekomendasi disimpan selamanya, jadi istilah boleh ditambah tetapi tidak boleh dihapus.
- **Tentang apa:** fakta menyebut instrumennya (`instrumentId`), atau kelas aset dan penerbitnya (`subject`). Keduanya kosong untuk angka tentang kamu.
- **Di web:** `/recommendations` berisi riwayat dengan filter hasil, dan `/recommendations/:id` menampilkan satu hasil. Setiap kalimat bisa dibuka untuk melihat nilai, rumus, sumber, dan waktu angkanya. Ada peringatan setelah `freshUntil` atau tanggal tinjau ulang lewat; isinya sendiri tidak berubah.
- **Pola keputusan:** `behavior` berisi kalimat untuk setiap [sinyal](behavior.md) yang berpengaruh, terpisah dari alasan dan tidak pernah ditulis AI.
- **Alternatif:** paling banyak 3, dan semuanya lolos kelayakan.
- **Kandidat yang ditolak** disimpan dengan semua alasannya, nilai yang ditemukan, dan batasnya.
- **Setiap kandidat**, lolos atau tidak, menyebut pembelian terkecil, kelipatan unit, dan harga dengan waktunya. Semuanya dibaca dari snapshot, jadi tetap seperti saat dinilai.
- **`freshUntil`:** setelah waktu ini, harga yang dipakai dianggap terlalu lama.
- **Versi:** kebijakan, rumus, skema, dan snapshot tercatat. Kalau AI yang menulis, provider, model, prompt, bentuk jawaban, dan validatornya juga tercatat.

## Keputusanmu

`POST /v1/recommendations/:id/decision` mencatat apa yang kamu putuskan. Iuno tidak membeli apa pun dan tidak membuat transaksi karenanya.

| Keputusan | Yang wajib diisi |
|---|---|
| `accept` | `actualAmount`, nominal yang benar-benar dipakai, kalau aksinya `CONSIDER_BUY` |
| `reject` | `reason` |
| `defer` | `reason` dan `reviewOn`, tanggal setelah hari ini |

- **Berubah pikiran** menambah keputusan baru. Yang lama tetap ada dan tidak bisa diubah, juga langsung di database. Yang berlaku adalah yang terakhir; semuanya ada di `GET /v1/recommendations/:id/decisions`.
- **Jeda pertimbangan:** kalau `pausedUntil` terisi, menerima sebelum waktu itu membutuhkan `reason`. Jeda ini hanya ada selama sinyal `fomo` yang menyebabkannya [masih berlaku](behavior.md#pengaruhnya).
- **Perasaan** (`emotion`) opsional dan hanya berasal dari pilihanmu.
- **Menautkan transaksi:** isi `recommendationId` saat mencatat transaksi. Rekomendasinya harus sudah kamu terima. Tautan itu tetap ada walaupun kamu berubah pikiran sesudahnya, karena transaksinya memang terjadi.
- **Alasan disimpan tanpa enkripsi**, berbeda dengan [jurnal](journal.md). Keputusan tidak bisa diubah, jadi kuncinya tidak akan pernah bisa diganti. Tulis hal yang pribadi di jurnal.

Di web, semua ini ada di bagian "Keputusanmu" pada halaman detail, setelah alasan dan risiko, bersama disclaimer. Tidak ada pilihan atau nominal yang sudah terisi. Sebelum menerima rekomendasi beli, kamu mencentang bahwa kamu membeli sendiri di luar Iuno. Nominal di atas usulan tetap boleh, dengan peringatan bahwa Iuno belum memeriksanya terhadap batas porsi dan kas. Setelah diterima, "Catat pembelian" membuka formulir transaksi yang sudah terisi sebagian; transaksinya baru tersimpan setelah kamu melengkapi dan menyimpannya.

## Rekonstruksi

`reconstruct(db, userId, recommendationId)` menghitung ulang keputusan dari snapshot dan kebijakan yang tersimpan, lalu membandingkannya dengan yang diterbitkan. Harga, profil, atau katalog yang berubah sesudahnya tidak berpengaruh. Snapshot yang isinya tidak cocok dengan sidik jarinya ditolak.

Kalau rumus berubah, versinya harus naik. Rekonstruksi rekomendasi lama lalu melaporkan `formula` sebagai perbedaan, dan tidak diam-diam menganggapnya sama.
