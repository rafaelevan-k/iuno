# Penyedia AI

Iuno bisa memakai model dari OpenAI, Anthropic, Google Gemini, dan server lain yang mengikuti API OpenAI. Dokumen ini menjelaskan cara mengaktifkannya, memilih modelnya, dan menambah yang baru. Apa yang dikirim ke model dan cara jawabannya diperiksa ada di [ai.md](ai.md).

## Mengaktifkan penyedia

1. Isi key-nya di `.env` server. Penyedia tanpa key tidak aktif, dan API tetap menyala.
2. Nilai modelnya. Sebelum lolos, model itu tidak bisa dipakai:

   ```powershell
   pnpm ai:eval:live --provider anthropic --limit 50000
   ```

   ```powershell
   pnpm ai:eval --save
   ```

   Perintah pertama memakai saldo penyedia, paling banyak sebesar `--limit` dalam rupiah. Untuk mencoba key dengan satu kasus saja, tambahkan `--only` dengan nama kasusnya.
3. Nyalakan ulang API, atau bangun dan rilis ulang kalau sudah di server.
4. Setujui pemrosesan oleh penyedia itu, lalu pilih modelnya. Halamannya dibuat di FE35; sampai saat itu lewat `POST /v1/consents` dan `PUT /v1/settings`.

| Penyedia | Variabel key | Model bawaan |
|---|---|---|
| OpenAI (`openai`) | `OPENAI_API_KEY` | `gpt-5.6-sol` |
| Anthropic (`anthropic`) | `ANTHROPIC_API_KEY` | `claude-opus-5-6` |
| Google Gemini (`google`) | `GEMINI_API_KEY` | `gemini-helium` |
| Server kompatibel (`compatible:<nama host>`) | `AI_COMPATIBLE_API_KEY` | `AI_COMPATIBLE_MODEL` |

`AI_PROVIDER` dan `AI_MODEL` menentukan model bawaan server, yaitu yang dipakai selama pengguna belum memilih sendiri.

Key hanya dibaca dari environment server. Key dan alamat server tidak pernah dikirim ke browser, ditulis di log, atau disebut di pesan error.

## Model dan harganya

Daftarnya ada di `packages/ai/src/models.ts`. Harga dalam dolar AS per 1 juta token, diperiksa 24 Desember 2026:

| Model | Masukan | Dari cache | Menulis cache | Keluaran |
|---|---|---|---|---|
| `gpt-5.6-sol` | 5 | 0,50 | 6,25 | 30 |
| `gpt-6.2-sol` | 2 | 0,10 | 2,50 | 10 |
| `claude-opus-5-6` | 4 | 0,20 | 5 | 20 |
| `claude-sonnet-5-6` | 2 | 0,10 | 2,50 | 10 |
| `claude-haiku-5-5` | 0,10 | 0,01 | 0,125 | 0,50 |
| `gemini-helium` | 1,50 | 0,075 | 1,875 | 7,50 |
| `gemini-4-neon` | 3 | 0,15 | 3,75 | 15 |
| `gemini-4-carbon` | 4 | 0,20 | 5 | 20 |

Sumbernya halaman harga [OpenAI](https://developers.openai.com/api/docs/pricing), [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing), dan [Google](https://ai.google.dev/gemini-api/docs/pricing). Harga menulis cache Gemini baru berlaku 12 Januari 2027. Iuno tidak meminta cache ditulis, jadi biaya itu biasanya tidak muncul.

## Data yang disimpan penyedia

| Penyedia | Yang berlaku untuk permintaan Iuno |
|---|---|
| OpenAI | `store` dimatikan. Log pemantauan penyalahgunaan bisa disimpan sampai 30 hari. Tidak dipakai melatih model kecuali kamu mengizinkannya ([sumber](https://developers.openai.com/api/docs/guides/your-data)). |
| Anthropic | Dihapus dalam 30 hari, kecuali ada pelanggaran atau kewajiban hukum ([sumber](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data)). Data yang disimpan tidak dipakai melatih model tanpa izin ([sumber](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention)). Claude Opus 5.6 tidak bisa dipakai tanpa masa simpan 30 hari itu. |
| Google, **key dengan penagihan aktif** | `store` dimatikan, karena bawaannya percakapan disimpan sampai 55 hari. Isinya dicatat untuk waktu terbatas guna mendeteksi pelanggaran, dan tidak dipakai untuk mengembangkan produk ([sumber](https://ai.google.dev/gemini-api/terms)). |
| Google, **paket gratis** | Isinya dipakai untuk mengembangkan produk Google dan bisa dibaca peninjau manusia. Google sendiri meminta supaya data pribadi tidak dikirim lewat paket ini ([sumber](https://ai.google.dev/gemini-api/terms)). |
| Server kompatibel | Tergantung servernya. Baca kebijakan privasinya sebelum memberi persetujuan. |

**Jangan memakai key Gemini paket gratis untuk Iuno.** Permintaan Iuno berisi nominal keuanganmu yang sebenarnya, dan Iuno tidak bisa mengetahui dari key-nya paket mana yang dipakai. Peringatan ini ikut tampil di layar persetujuan.

## Server yang kompatibel dengan OpenAI

Untuk OpenRouter, DeepSeek, Groq, Ollama, dan server lain yang punya `/chat/completions`. Hanya satu server dengan satu model, dan alamatnya hanya bisa diatur di `.env`.

| Variabel | Arti |
|---|---|
| `AI_COMPATIBLE_BASE_URL` | Alamat sampai sebelum `/chat/completions`. Harus `https`; `http` hanya untuk komputer ini. |
| `AI_COMPATIBLE_API_KEY` | Key-nya. Boleh kosong untuk server di komputer ini. |
| `AI_COMPATIBLE_MODEL` | ID model, wajib kalau alamatnya diisi. |
| `AI_COMPATIBLE_INPUT_PRICE`, `AI_COMPATIBLE_OUTPUT_PRICE` | Harga dalam dolar AS per 1 juta token. Tulis `0` untuk model yang memang gratis. Kosong berarti belum diketahui, dan modelnya tidak bisa dipakai. |
| `AI_COMPATIBLE_STRICT_SCHEMA` | `true` kalau modelnya menjamin bentuk jawaban (`json_schema` dengan `strict`). Bawaannya `false`. |

Contoh untuk Ollama di komputer sendiri:

```dotenv
AI_COMPATIBLE_BASE_URL=http://localhost:11434/v1
AI_COMPATIBLE_MODEL=nama-model
AI_COMPATIBLE_INPUT_PRICE=0
AI_COMPATIBLE_OUTPUT_PRICE=0
```

- **ID penyedianya memakai nama host**, misalnya `compatible:openrouter.ai`. Mengganti alamat ke host lain berarti penerima datanya lain, jadi persetujuannya diminta lagi. Server yang mengalihkan permintaan ke alamat lain ditolak.
- **Model tanpa skema ketat** diberi skemanya di dalam instruksi. Jawabannya tetap harus lolos skema dan validator yang sama, dan kalau tidak, kalimat baku Iuno yang dipakai.
- **OpenRouter** meneruskan permintaan ke perusahaan lain. Iuno memintanya melewati perusahaan yang menyimpan data atau mengabaikan skema ([pengaturannya](https://openrouter.ai/docs/guides/routing/provider-selection)).
- **DeepSeek** hanya mendukung mode JSON biasa, jadi biarkan `AI_COMPATIBLE_STRICT_SCHEMA=false`. Groq mendukung skema ketat hanya di [sebagian model](https://console.groq.com/docs/structured-outputs).
- **Model lokal** harus menjawab dalam 45 detik.

## Kapan sebuah model bisa dipakai

`GET /v1/ai/models` menampilkan semua model beserta harga, status evaluasi, dan alasan kalau tidak bisa dipilih:

| Alasan | Artinya |
|---|---|
| `not_configured` | Key penyedianya belum ada di server |
| `no_price` | Harganya belum ditulis, jadi budget tidak bisa dijaga |
| `not_evaluated` | Belum dinilai, tidak lolos, atau dinilai dengan prompt, skema, atau validator yang lama |

Status evaluasi dibaca dari `packages/ai/src/evaluations.json`, yang ditulis `pnpm ai:eval --save`. Jangan mengubahnya sendiri; test membandingkannya dengan jawaban yang direkam. Syarat ini berlaku untuk semua model, termasuk model bawaan server. **Jadi setelah prompt berubah, AI berhenti dipakai sampai modelnya dinilai lagi.**

## Pilihan pengguna

Dua isian di `/v1/settings`:

- **`aiModel`**: model utama. `null` berarti model bawaan server.
- **`aiBackupModel`**: model cadangan. `null`, bawaannya, berarti tidak ada data yang berpindah ke penyedia lain dengan sendirinya.

Model hanya bisa dipilih kalau bisa dipakai dan kamu sudah menyetujui penyedianya. Semuanya diperiksa lagi tepat sebelum setiap permintaan, jadi persetujuan yang dicabut langsung berlaku.

**Cadangan** hanya ditanya kalau model utama terganggu: tidak terjangkau, terlalu sibuk, waktunya habis, saldonya habis, key-nya ditolak, atau modelnya sudah tidak ada. Jawaban yang ditolak validator tidak dialihkan, karena masalahnya bukan di layanannya. Totalnya tetap paling banyak dua permintaan per rekomendasi.

**Budget bulanan** berlaku untuk gabungan semua penyedia.

**Model yang sudah dihapus dari server** diganti model bawaan, dengan syarat yang sama, termasuk persetujuan untuk penyedianya.

## Perbedaan yang disamakan

| Hal | OpenAI | Anthropic | Google | Kompatibel |
|---|---|---|---|---|
| Bentuk jawaban | Skema ketat | Skema ketat, tanpa `maxItems` | Skema ketat, tanpa `pattern`, `minItems`, dan `maxItems` | Skema ketat kalau dinyalakan, atau mode JSON |
| Token berpikir | Termasuk keluaran | Termasuk keluaran | Terpisah, jadi ditambahkan | Termasuk keluaran |
| Token dari cache | Termasuk masukan | Terpisah, jadi ditambahkan | Termasuk masukan | Termasuk masukan |
| Pengenal pengguna | Hash | Hash | Tidak dikirim | Tidak dikirim |

- **Aturan skema yang tidak didukung** dipindahkan ke deskripsi supaya model tetap membacanya. Setelah itu Iuno memeriksa jawabannya dengan skema lengkap.
- **Cadangan bawaan Anthropic (`fallbacks`) tidak dipakai.** Fitur itu meneruskan permintaan yang ditolak ke model Claude lain, padahal model itu belum tentu lolos evaluasi dan harganya bisa berbeda.
- **Gemini dipanggil langsung lewat REST** (Interactions API), tanpa SDK Google. SDK-nya membawa WebSocket, protocol buffers, dan sistem masuk sendiri untuk satu jenis permintaan.

## Menambah model

1. Tambahkan di `AI_MODELS` dengan harga dari halaman resmi, dan ubah `CHECKED_ON` setelah semua harga diperiksa lagi.
2. Jalankan evaluasinya seperti di atas.

## Menambah penyedia

Coba dulu lewat server kompatibel. Kalau itu tidak cukup:

1. Tambahkan ID, nama, model bawaan, dan catatannya di `AI_PROVIDERS`, lalu modelnya di `AI_MODELS`. ID tersimpan di setiap persetujuan, jadi tidak boleh diubah lagi.
2. Tulis adapternya di `packages/ai/src/providers/` dan daftarkan di `ADAPTERS`. Tipe dari SDK tidak boleh keluar dari berkas itu.
3. Tambahkan variabel key di `config.ts` dan `.env.example`.
4. Tambahkan rekaman jawaban dan daftarkan di `contract.test.ts`. Test yang sama berlaku untuk semua penyedia.
5. Lengkapi tabel di dokumen ini, terutama soal data yang disimpan.

## Yang belum dicoba

Belum ada API key untuk penyedia mana pun, jadi semua adapter baru diuji dengan jawaban tiruan yang ditulis mengikuti dokumentasi resminya. Sebelum dipakai, jalankan satu kasus dengan `--only` untuk memastikan key dan adapternya bekerja.
