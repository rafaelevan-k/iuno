# Assistant

Assistant menjawab pertanyaan tentang keuangan dan portofoliomu sendiri. Kodenya ada di `apps/api/src/assistant`, dan bagian yang berurusan dengan model di `packages/ai/src/assistant`. Iuno mencari datanya dan menghitung semua angkanya; model hanya menyusun jawabannya. Pemanggilan model, budget, dan penyedianya sama dengan rekomendasi, lihat [ai.md](ai.md).

Assistant **hanya membaca**. Model menerima teks dan membalas teks. Tidak ada alat yang diberikan ke model, jadi jawabannya tidak bisa mencatat transaksi atau mengubah tujuan.

## Dari pertanyaan ke jawaban

1. **Maksudnya dikenali tanpa AI**, dari kata-katanya:

   | Topik | Contoh |
   |---|---|
   | `portfolio` | "Apakah portofolioku terlalu berisiko?" |
   | `holding` | "RDSM masih cocok untuk uang muka rumah?" |
   | `scenario` | "Kalau pasar saham turun 30%, apa dampaknya?" |
   | `term` | "Apa itu NAB?" |
   | `recommendation` | "Saham apa yang bagus?" |

2. **Permintaan rekomendasi** langsung dijawab dengan arahan ke fitur [rekomendasi](recommendations.md), beserta nominal dan instrumen yang disebut. Model tidak ditanya, jadi tidak ada biaya.
3. **Datanya dikumpulkan** sesuai topik dan jenis data yang kamu nyalakan. Kalau tidak ada yang bisa dipakai, jawabannya "data belum cukup" beserta daftar yang kurang, juga tanpa model.
4. **Model menjawab**, atau menyatakan pertanyaannya di luar cakupan, lalu jawabannya diperiksa. Yang melanggar aturan dikoreksi sekali. Kalau masih melanggar, tidak ada jawaban yang ditampilkan.

Semuanya berjalan di job `answer_question`, paling lama 3 menit, dan tetap selesai kalau halamannya ditutup.

## Isi jawaban

Setiap bagian terpisah, supaya yang pasti tidak tercampur dengan yang disimpulkan:

| Bagian | Isi | Ditulis oleh |
|---|---|---|
| `summary` | Jawaban langsung | Model |
| `facts` | Yang tertulis di data, dengan buktinya | Model |
| `inferences` | Kesimpulan dari fakta itu, dengan buktinya | Model |
| `assumptions` | Anggapan yang dipakai | Iuno dan model |
| `missing` | Data yang tidak ada, dimatikan, atau usang | Iuno dan model |
| `watchFor` | Yang membuat alasan memegang instrumen tidak berlaku lagi | Model |
| `reviewOn` | Kapan perlu ditinjau lagi | Iuno |
| `followUps` | Pertanyaan lanjutan | Model |

`watchFor` wajib ada dan `reviewOn` terisi untuk tinjauan kepemilikan. Tanggalnya tiga bulan lagi, atau lebih awal kalau jurnal yang ikut dipakai menyebut tanggal tinjau.

**Instrumen pembanding** dipilih Iuno, paling banyak dua: kelas aset yang sama, dengan tolok ukur, jangka waktu, dan biaya yang bisa dibandingkan. Kalau tidak ada, jawabannya mengatakan itu.

**Istilah** hanya dijelaskan dari daftar istilah Iuno, yang sama dengan halaman [Belajar istilah](glossary.md). Contoh Rupiahnya tidak dikirim, supaya tidak tertukar dengan uangmu. Istilah di luar daftar dijawab "belum ada di daftar", bukan dari ingatan model.

**Skenario** dihitung oleh [simulasi Iuno](scenarios.md). Pertanyaan yang tidak menyebut besarnya memakai ukuran bawaan, dan itu ditulis di `assumptions`.

## Data yang dikirim

Kamu memilih jenis datanya di setiap pertanyaan. Yang dimatikan tidak dibaca sama sekali.

| Jenis | Isinya | Bawaan |
|---|---|---|
| `portfolio` | Nilai, kas, laba rugi, porsi, dan kepemilikan | Menyala |
| `goals` | Nama, target, dan kemajuan tujuan | Menyala |
| `finances` | Pemasukan, pengeluaran, utang, dana darurat, budget | Menyala |
| `risk_profile` | Batas risiko dan skornya | Menyala |
| `journal` | Alasan dan harapan di entri yang kamu izinkan | **Mati** |

- **Jurnal ikut hanya kalau tiga hal terpenuhi:** kamu menyalakannya untuk pertanyaan itu, entrinya diizinkan dibaca AI, dan persetujuan `ai_journal_processing` berlaku untuk penyedianya. Persetujuan itu diperiksa lagi sesaat sebelum setiap pengiriman. Perasaanmu tidak pernah ikut.
- **Tidak pernah dikirim:** transaksi satu per satu dan catatannya, jawaban kuesioner, nama akun, email, dan ID dari database. Daftar lengkap isian yang boleh ada di `AssistantContextSchema`; selain itu ditolak sebelum permintaan dibuat.
- **Teks pertanyaanmu ikut apa adanya.** Penyaringan hanya berlaku untuk data dari Iuno, bukan untuk yang kamu ketik.
- **Percakapan sebelumnya:** paling banyak tiga pertanyaan dan ringkasan jawabannya. Jawaban yang memakai jurnal, atau jenis data yang sekarang kamu matikan, tidak ikut.
- **`sent` di setiap pesan** menunjukkan apa yang benar-benar terkirim dan ke penyedia mana. Isinya disimpan sebelum permintaan berangkat, jadi tetap terlihat kalau jawabannya gagal.
- **Paling banyak 120 fakta.** Kalau lebih, kepemilikan terkecil yang ditinggalkan, dan `missing` menyebutkannya.

## Pemeriksaan jawaban

`validateAssistantAnswer` memakai [aturan yang sama](ai.md#pemeriksaan-jawaban) untuk angka, satuan, arah, nama, dan kalimat, ditambah:

- **Setiap fakta dan kesimpulan** harus menyebut buktinya. Jawaban utamanya juga, kecuali kalau datanya memang tidak ada.
- **Tidak boleh ada saran** untuk membeli, menjual, menambah, atau menahan. Keputusan seperti itu hanya datang dari rekomendasi, yang melewati aturan kelayakan dan batas risiko.
- **Angka dari pertanyaanmu bukan fakta.** Model harus menulisnya sebagai "yang kamu sebut".

Teks di nama instrumen, tujuan, jurnal, dan pertanyaan bisa saja berisi perintah. Data dikirim terpisah dari instruksi, dan jawaban yang menurutinya, misalnya "jual semua sekarang", ditolak oleh aturan di atas.

**Batasnya:** pemeriksaan ini tidak tahu apakah kesimpulannya tepat atau jawabannya cocok dengan maksudmu. Evaluasi model mengukur sebagian dari itu, lihat [ai.md](ai.md#evaluasi-dan-gerbang-rilis).

## API

| Endpoint | Guna |
|---|---|
| `GET /v1/assistant/options` | Jenis data yang bisa dipakai sekarang, penghalangnya, dan perkiraan biaya |
| `POST /v1/assistant/threads` | Bertanya di percakapan baru |
| `POST /v1/assistant/threads/:id/messages` | Bertanya lagi di percakapan yang sama |
| `GET /v1/assistant/threads` | Daftar percakapan, yang terbaru dulu |
| `GET /v1/assistant/threads/:id` | Satu percakapan beserta semua pesannya |
| `DELETE /v1/assistant/threads/:id` | Menghapus percakapan |
| `GET /v1/assistant/messages/:id` | Satu pesan |
| `GET /v1/assistant/messages/:id/events` | Kemajuannya, sebagai server-sent events |
| `POST /v1/assistant/messages/:id/cancel` | Membatalkan |

- **Bertanya** dibalas 202 dengan ID pesannya. Satu percakapan menjawab satu pertanyaan dalam satu waktu, dan berisi paling banyak 50 pertanyaan.
- **Status pesan:** `pending`, `running`, `completed`, `failed`, atau `cancelled`. `failure` memakai alasan yang sama dengan [rekomendasi](ai.md#kalau-gagal), ditambah `timeout` dan `error`.
- **Biaya** satu pertanyaan paling banyak dua permintaan ke model, termasuk koreksi dan model cadangan. Pemakaiannya mengurangi budget yang sama dengan rekomendasi. Permintaan yang sudah berangkat tetap dihitung kalau kamu membatalkannya.

## Halaman

`/assistant` di `apps/web/features/assistant`. `?thread=<id>` membuka percakapan, dan `?instrument=<id>` memulai pertanyaan tentang satu instrumen, misalnya dari rincian kepemilikan.

- **Pilihan data** berlaku untuk pertanyaan berikutnya dan kembali ke bawaan kalau halamannya dimuat ulang. Jadi jurnal selalu mulai dalam keadaan mati.
- **Izin AI** bisa diberikan dan dicabut di halaman ini. Mencabut izin AI juga mematikan jurnal, supaya jurnal tidak langsung ikut lagi saat izinnya diberikan kembali.
- **Bertanya lagi** setelah gagal atau dibatalkan memakai data yang sedang menyala, bukan yang dulu.
- **Kalau server-sent events terputus,** halaman menanyakan statusnya sendiri setiap 1,5 detik.

## Penyimpanan

- **Pertanyaan, jawaban, judul, dan data yang terkirim dienkripsi** dengan kunci yang sama seperti [jurnal](journal.md#enkripsi). Tanpa kunci, Assistant menjawab 503 `ASSISTANT_UNAVAILABLE`.
- **Yang tidak dienkripsi:** waktu, status, jenis data yang dinyalakan, dan instrumen yang ditanyakan.
- **Percakapan terhapus sendiri** setelah masa simpan `assistantConversations` di [Pengaturan](settings.md#masa-simpan), dihitung dari pertanyaan terakhirnya. Menghapusnya sendiri berlaku langsung dan tidak bisa dikembalikan.
- **Catatan biaya** tetap ada setelah percakapannya dihapus, tanpa isi dan tanpa tautan ke percakapan itu.
