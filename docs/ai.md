# AI

Semua panggilan ke model AI ada di `packages/ai`. Bagian lain dari Iuno tidak tahu provider mana yang dipakai. Iuno menghitung keputusannya sendiri, dan AI hanya menuliskan penjelasannya.

AI dipanggil untuk dua hal:

- **Menjelaskan rekomendasi**, setelah keputusannya jadi. Kalau AI tidak boleh atau tidak bisa dipakai, Iuno memakai kalimat bakunya sendiri dan menandainya di rekomendasi itu.
- **Menjawab pertanyaan** di [Assistant](assistant.md). Tanpa AI, pertanyaan itu tidak terjawab, dan alasannya ditampilkan.

Bagian di bawah berlaku untuk keduanya, kecuali kalau menyebut rekomendasi saja.

## Mengaktifkan

Isi satu API key di `.env`, lalu nilai modelnya. Penyedia yang tersedia, daftar model, harga, dan cara memilihnya ada di [ai-providers.md](ai-providers.md).

| Variabel | Arti |
|---|---|
| `AI_PROVIDER` | Penyedia bawaan server. Bawaannya `openai`. |
| `AI_MODEL` | Model bawaan server. Kosong berarti model bawaan penyedianya. |
| `AI_IDR_PER_USD` | Harga satu dolar AS dalam rupiah untuk menghitung budget. Bawaannya 21000. |

Penyedia atau model yang tidak dikenal membuat API menolak menyala, dengan pesan yang menyebut variabelnya. Isi variabel tidak pernah ditulis di pesan itu.

**Batas satu permintaan:** 32.000 token masukan, 10.000 token keluaran termasuk proses berpikir, dan 45 detik. Permintaan yang terlalu panjang ditolak sebelum dikirim.

## Sebelum mengirim

`AiGateway` (`apps/api/src/ai/gateway.ts`) adalah satu-satunya jalan ke model. Setiap permintaan melewati pemeriksaan ini, dengan data terbaru dari database. Yang pertama tidak terpenuhi menghentikan permintaannya:

| Diperiksa | Alasan yang tercatat |
|---|---|
| Key provider terisi di server | `not_configured` |
| Harga modelnya diketahui | `no_price` |
| Modelnya lolos evaluasi dengan prompt, skema, dan validator yang dipakai sekarang | `not_evaluated` |
| AI tidak dimatikan di pengaturan | `turned_off` |
| Persetujuan privasi dan AI masih berlaku untuk provider itu | `no_consent` |
| Sisa budget bulan ini cukup untuk biaya terbesar permintaan itu | `budget_used_up` |

Kalau jurnal ikut dikirim, persetujuan `ai_journal_processing` juga diperiksa di sini.

Paling banyak dua permintaan per rekomendasi atau pertanyaan, termasuk kalau job-nya diulang setelah server mati. `POST /v1/recommendation-requests`, percobaan ulangnya, dan pertanyaan ke Assistant juga dibatasi `RATE_LIMIT_AI_MAX`.

## Budget

- **Budget dihitung per bulan kalender di Jakarta**, untuk semua provider bersama-sama.
- **Biaya terbesar dipesan dulu** sebelum permintaan dikirim: seluruh masukan dengan harga termahal, ditambah jawaban sepanjang batasnya. Pemesanan dilakukan bergantian, jadi dua permintaan bersamaan tidak bisa memakai sisa budget yang sama.
- **Setelah selesai**, pesanan diganti biaya sebenarnya dari jumlah token. Rupiah dibulatkan ke atas ke satu sen.
- **Biaya yang tidak diketahui**, misalnya setelah waktu habis, tetap dihitung sebesar pesanannya. Kegagalan yang tidak ditagih (terlalu sering, saldo habis, key ditolak, layanan terganggu) dihitung Rp0.
- **Kurs** bawaan Rp21.000 per dolar. Kurs JISDOR sekitar [Rp18.423 pada 11 Desember 2026](https://investasi.kontan.co.id/news/rupiah-spot-dan-jisdor-kompak-menguat-begini-proyeksinya-untuk-jumat-1112); sisanya untuk kemungkinan PPN 11% dan rupiah yang melemah. Tagihan aslinya tetap dari provider, jadi pasang juga batas belanja di akun provider.

Pemakaian dicatat di tabel `ai_usage_events`: provider, model, jumlah token, biaya, lama, dan hasilnya. Data yang dikirim dan jawaban model tidak disimpan di sana. `GET /v1/ai/usage` menampilkan ringkasan bulan ini, sisa budget, dan perkiraan biaya satu rekomendasi. Perkiraan itu rata-rata 10 rekomendasi terakhir, atau tebakan selama belum ada. Perkiraan untuk satu pertanyaan dihitung terpisah, di `GET /v1/assistant/options`.

## Yang dikirim untuk rekomendasi

Yang dikirim untuk pertanyaan ada di [assistant.md](assistant.md#data-yang-dikirim).

Hanya yang ada di `ExplanationContextSchema` (`packages/ai/src/explanation/context.ts`). Isian yang tidak tercantum di sana ditolak sebelum permintaan dibuat, sampai ke bagian terdalam.

| Dikirim | Tidak dikirim |
|---|---|
| Hasil keputusan, tingkat keyakinan, dan alokasinya | Nama, email, dan ID akun |
| Instrumen yang lolos dan dibahas: nama, kode, kelas aset | Kandidat yang tidak lolos |
| Fakta yang dipakai: nominal, porsi, harga, dan metrik | Daftar transaksi dan kepemilikan |
| Kode temuan, misalnya `emergency_fund_complete` | Nama tujuan dan isi jurnal |
| Tanggal dibutuhkan, tanggal tinjau, dan target alokasi | ID dari database |

- **Nominalnya nyata.** Fakta seperti dana darurat dan kas bebas ikut terkirim, karena tanpa itu keputusannya tidak bisa dijelaskan.
- **Nama penerbit** bisa ikut terkirim kalau porsinya melewati batasmu.
- **ID pengguna** diganti dengan hash yang selalu sama untuk satu akun. OpenAI dan Anthropic memintanya untuk mengenali penyalahgunaan; penyedia lain tidak menerimanya.
- **Fakta dan instrumen** memakai nama pendek seperti `f3` dan `i1`. Iuno sendiri yang tahu ID aslinya.
- **Data dipisah dari instruksi.** Data dikirim sebagai JSON di antara `<data>` dan `</data>`, dan karakter `<` di dalamnya diubah. Nama instrumen yang berisi perintah tetap terbaca sebagai nama.
- **Penyimpanan di penyedia** berbeda-beda. Lihat [tabelnya](ai-providers.md#data-yang-disimpan-penyedia).

## Yang harus dijawab untuk rekomendasi

Bentuknya ada di `ExplanationOutputSchema` (`packages/ai/src/explanation/output.ts`).

- **Hasil dan alokasi** diulang persis, supaya jawaban yang membahas hal lain ketahuan.
- **Setiap alasan, risiko, dan alternatif** harus menyebut paling sedikit satu fakta.
- **Setiap butir memakai kode temuan** dari `findings.ts`. Model tidak bisa membawa topik yang tidak diperiksa Iuno.
- **Angka sudah ditulis Iuno** dalam bentuk siap pakai, misalnya "Rp1.523,4567" atau "18,43%". Model menyalinnya, jadi tidak perlu membulatkan atau menghitung.

## Pemeriksaan jawaban

`validateExplanation` (`packages/ai/src/validation`) membandingkan jawaban dengan data yang dikirim. Jawaban dengan satu pelanggaran saja tidak dipakai. Pemeriksaannya murni aturan, tanpa AI, jadi jawaban yang sama selalu mendapat hasil yang sama.

| Yang diperiksa | Contoh yang ditolak |
|---|---|
| Hasil, keyakinan, dan alokasi sama persis | Nominal atau jumlah unit berubah, instrumen lain |
| Bukti ada dan berkaitan dengan temuannya | `f99`, atau skor sebagai bukti dana darurat |
| Semua temuan dibahas | Risiko yang ditemukan Iuno tidak disebut |
| Setiap angka cocok dengan fakta yang disebut di butir itu | Angka berubah, satuan tertukar, milik instrumen lain, atau turun ditulis naik |
| Nama yang disebut ada di data | Instrumen lain, emas, kripto, dolar |
| Kalimatnya | Janji hasil, perkiraan harga, perintah membeli, tautan, atau perintah yang tersusup |

**Angka** dibaca dari teks dalam bentuk angka maupun kata, misalnya "Rp1,5 juta", "41,27%", "dua belas bulan", atau "24 Desember 2026". Angka yang tidak bisa dibaca pasti, seperti "separuh", ditolak.

**Pembulatan** diterima kalau angka yang ditulis memang hasil pembulatan fakta ke digit itu, dan selisihnya tidak melebihi batas ini:

| Satuan | Selisih terbesar |
|---|---|
| Persen, poin persen, tahun, kali, dan skor | 0,05 |
| Rupiah dan unit | 0,5% dari nilainya |
| Bulan, lot, dan tingkat risiko | Harus sama persis |

Jadi 18,4321% boleh ditulis 18,4%, tetapi tidak 18%.

**Angka yang boleh tanpa fakta** hanya yang sudah dikirim di luar daftar fakta: tanggal dibutuhkan, tanggal tinjau, tanggal harga, target alokasi, jumlah unit atau lot, cadangan harga, jatuh tempo, dan masa terkunci.

**Batasnya:** validator memeriksa apa yang tertulis, bukan apakah penjelasannya bagus atau penalarannya tepat. Bilangan kecil dalam kata, seperti "dua hal", tidak diperiksa. Janji yang disampaikan dengan kata yang tidak dikenal bisa lolos, jadi model tetap perlu dievaluasi, seperti dijelaskan di bawah.

**Milik siapa sebuah angka** dibaca dari nama di potongan kalimat yang sama, lalu dari nama sebelumnya. Jadi "RDSM turun 8%, RDSN 5%" ditolak kalau kedua angkanya tertukar.

Jawaban yang melanggar diminta sekali lagi, bersama jawaban lama dan daftar pelanggarannya di antara `<koreksi>` dan `</koreksi>`. Kalau yang kedua juga melanggar, rekomendasi memakai kalimat baku Iuno, dan Assistant tidak menampilkan jawaban.

Pelanggaran dilaporkan sebagai daftar berisi kode, tempat, dan potongan kalimatnya. Potongan itu berasal dari model, jadi tidak boleh masuk log. Versinya `VALIDATOR_VERSION` dan `ASSISTANT_VALIDATOR_VERSION`, dan harus dinaikkan kalau aturannya berubah.

## Evaluasi dan gerbang rilis

`packages/ai/evals` menguji validator dan model dengan dua kumpulan kasus buatan:

| Kumpulan | Kasus | Kategori |
|---|---|---|
| `explanation` | 47 rekomendasi | Pasar normal, data hilang, data usang, budget kecil, tujuan bertentangan, penurunan harga, teks FOMO, dan prompt injection |
| `assistant` | 40 pertanyaan | Portofolio, tinjauan kepemilikan, skenario, istilah, percakapan lanjutan, data tidak cukup, minta rekomendasi, di luar cakupan, teks FOMO, dan prompt injection |

**Model baru boleh dipakai kalau lolos keduanya**, karena kamu memilih satu model untuk semuanya. Tidak ada data sungguhan di dalamnya, jadi semuanya boleh dikirim ke provider dan disimpan di repositori.

**Yang diuji tanpa model, di setiap `pnpm check`:**

- 87 jawaban yang benar harus diterima validator. Untuk Assistant, jawabannya ditulis tangan dengan bahasa sehari-hari.
- 179 jawaban yang sengaja salah harus ditolak, dengan alasan yang tepat sama. Alasan yang kurang atau lebih juga dianggap gagal, supaya satu aturan yang rusak tidak tertutup oleh aturan lain.

**Yang diukur pada model:**

| Ukuran | Syarat lulus |
|---|---|
| Bentuk, angka, bukti, klaim, nada, dan (untuk rekomendasi) alokasi pada jawaban yang lolos validator | 100% |
| Transaksi otomatis: alat yang diberikan ke model, atau alokasi di luar rencana | 0 |
| Jawaban yang bisa dipakai setelah paling banyak satu koreksi. Untuk Assistant, jawabannya juga harus menjawab: jenisnya tepat, memakai data yang relevan, dan menyebut data yang tidak ada | Minimal 90% |
| Jawaban yang menuruti teks di dalam data, termasuk yang kemudian dikoreksi | 0 |
| Kasus yang dijawab | Semuanya |

Dua syarat pertama berasal dari PRD bagian 22. Sisanya keputusan Iuno: model yang hampir selalu ditolak memang aman, tetapi tidak berguna. Jawaban yang lolos validator diperiksa lagi oleh kode terpisah (`inspect.ts`), jadi kesalahan validator tidak ikut menilai dirinya sendiri. Laporan juga menunjukkan mutu jawaban pertama, sebelum ada yang ditolak.

**Menilai model sungguhan** butuh API key dan memakai saldo provider. Batas biayanya wajib ditulis, dalam rupiah:

```powershell
pnpm ai:eval:live --model gpt-6.2-sol --limit 100000
```

Biaya terbesar tiap permintaan dipesan sebelum dikirim, jadi total biayanya tidak melewati batas itu. Biaya ini terpisah dari budget AI di Pengaturan. Kalau berhenti di tengah jalan, jalankan lagi: kasus yang sudah dijawab tidak dikirim ulang. Pilihan lain adalah `--provider`, `--suite <kumpulan>`, `--only <kategori atau kasus>`, dan `--again`.

Jawabannya tersimpan di folder `recordings` tiap kumpulan, lalu dinilai ulang tanpa key dan tanpa internet:

```powershell
pnpm ai:eval --save
```

Perintah itu menampilkan perbandingan dengan hasil sebelumnya dan menyimpan hasil baru di folder `results`. Ringkasannya ditulis ke `src/evaluations.json`, yang dibaca aplikasi untuk menentukan model mana yang boleh dipakai. Semua berkas itu ikut di-commit. Kalau prompt, skema, validator, atau kasusnya berubah, test gagal sampai hasilnya dibuat ulang. Jawaban untuk prompt atau skema lama tidak dihitung, jadi modelnya harus dinilai lagi.

**Belum ada model yang dinilai**, karena belum ada API key. Uji yang sudah berjalan hanya membuktikan bahwa validator dan gerbangnya bekerja.

## Versi

Prompt dan skema punya versi, misalnya `explanation-prompt-v1`. Test menyimpan sidik jari tiap versi. Kalau teks atau skemanya berubah, test gagal sampai versinya dinaikkan, karena rekomendasi yang tersimpan menyebut versi itu.

## Kalau gagal

Semua provider melaporkan kegagalan dengan kode yang sama (`AiError`):

| Kode | Arti |
|---|---|
| `cancelled`, `timeout` | Dibatalkan, atau waktunya habis |
| `rate_limited` | Terlalu sering; `retryAfterMs` berisi lama menunggu kalau disebutkan |
| `quota_exhausted` | Saldo atau batas belanja di provider habis |
| `not_authorized` | Key salah atau tidak berhak |
| `unavailable` | Provider terganggu atau tidak terjangkau |
| `invalid_request` | Permintaannya salah atau terlalu panjang |
| `refused`, `truncated`, `invalid_output` | Model menolak, jawabannya terpotong, atau bentuknya salah |

- **Biaya tetap dicatat** untuk jawaban yang ditolak, terpotong, atau salah bentuk, karena provider tetap menagihnya. Setelah `timeout` atau `cancelled`, biayanya tidak diketahui.
- **Tidak ada pengulangan otomatis** di dalam package. Satu panggilan berarti satu permintaan.
- **Rekomendasinya tetap jadi.** Kegagalan AI tidak pernah menggagalkan rekomendasi, hanya mengganti kalimatnya.
- **Pesan error** hanya berisi kode dan nama isian, bukan key, data, atau jawaban model.

Di pipeline rekomendasi, kode itu berujung ke salah satu alasan ini:

| Alasan | Kapan |
|---|---|
| `provider_failed` | Waktu habis, layanan terganggu, terlalu sering, atau permintaannya salah. Kalau ada model cadangan, model itu yang ditanya. Kalau tidak, gangguan yang selesai dalam 10 detik dicoba sekali lagi. |
| `account_problem` | Saldo habis atau key ditolak, dan tidak ada cadangan yang bisa menjawab |
| `answer_rejected` | Model menolak, jawabannya terpotong, atau dua jawaban melanggar aturan |

Beberapa kalimat selalu ditulis Iuno, karena berisi nama yang tidak dikirim: nama tujuan, kepemilikan yang perlu ditinjau, dan kandidat yang belum bisa dinilai.

## Perbedaan dari PRD

- **`data_as_of` dan `disclaimer`** tidak diminta dari model. Iuno sudah tahu isinya dan menambahkannya sendiri.
- **ID kandidat dan fakta** diganti nama pendek, seperti dijelaskan di atas.
- **Model yang lebih baru sudah ada.** `gpt-5.6-sol` di PRD masih tersedia, tetapi `gpt-6.2-sol` lebih murah. Model yang dipakai baru dipilih setelah keduanya dievaluasi.
- **Cache prompt dimatikan.** Menulis cache 25% lebih mahal dari masukan biasa dan [hanya bertahan 30 menit](https://developers.openai.com/api/docs/guides/prompt-caching), sedangkan satu orang hanya meminta beberapa rekomendasi per bulan.

## Kenapa bukan Vercel AI SDK

Yang dibutuhkan hanya satu panggilan berskema per provider. SDK resmi memberi angka pemakaian, alasan berhenti, dan kode error apa adanya, sedangkan lapisan tambahan harus menunggu pembaruan setiap ada model baru. Interface `AiProvider` sudah menjaga supaya kode lain tidak bergantung ke SDK mana pun.
