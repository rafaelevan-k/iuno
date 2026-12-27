# Pemantauan dan analitik

Dua hal yang terpisah:

- **Pemantauan** menjawab "apa yang rusak, dan di mana?". Isinya log, trace, metrik, dan laporan galat.
- **Analitik produk** menjawab "apakah Iuno berguna dan berjalan sesuai target?". Isinya hanya ada di database Iuno sendiri.

Keduanya tidak memuat nominal, email, isi jurnal, pertanyaan, atau pencarian.

## Mencari penyebab masalah

Setiap permintaan punya **trace ID**. Browser membuatnya dan mengirimnya sebagai `X-Request-Id`; kalau tidak ada, API yang membuat. ID yang sama ikut ke semua yang dipicu permintaan itu:

| Tempat | Cara mencarinya |
|---|---|
| Jawaban API | Header `X-Request-Id` |
| Log | `traceId` di setiap baris |
| Pekerjaan latar belakang | `jobs.trace_id`, dan tampil di halaman Kesehatan sistem untuk job yang gagal |
| Panggilan AI | `ai_usage_events.trace_id`, bersama model, token, dan biayanya |
| Jejak audit | `audit_events.trace_id` |
| Sentry | Trace dengan ID yang sama tanpa tanda hubung, dan tag `traceId` pada galat |

Job berkala tidak diminta siapa pun, jadi trace ID-nya sama dengan ID job-nya.

## Mengaktifkan Sentry

Tanpa DSN tidak ada yang dikirim, dan SDK-nya tidak dimuat. Log tetap berjalan.

1. Isi `SENTRY_DSN` di environment API, dan `IUNO_RELEASE` dengan ID lengkap commit yang berjalan.
2. Isi nama yang sama saat **membangun** web. Nilainya ikut tersimpan di file JavaScript, karena browser mengirim laporannya langsung. DSN memang boleh diketahui umum. Alur rilis di [deployment](deployment.md) mengisi `IUNO_RELEASE` sendiri.

Sampai sekarang ini baru diuji dengan server tiruan, belum dengan akun Sentry sungguhan. Source map belum diunggah, jadi letak galat di browser menunjuk ke file yang sudah dipadatkan.

## Yang boleh keluar

Semua lewat satu paket, `packages/telemetry`. Caranya **daftar yang diizinkan**, bukan daftar yang disensor: sesuatu yang baru tidak ikut keluar sampai ada yang menambahkannya, sehingga penyaring tidak perlu mengenali nominal atau email.

- **Field** (`fields.ts`): trace ID, job ID, metode, pola alamat seperti `/v1/goals/:goalId`, status, lama, percobaan, jenis galat, kode galat, dan beberapa kata dari kode seperti jenis job. Setiap field punya pola, dan nilai yang tidak cocok dibuang. Kata tidak boleh memuat angka, jadi password atau kunci tidak lolos.
- **Nama** (`names.ts`): kalimat log, nama span, dan nama metrik dipilih dari daftar.
- **Galat** (`errors.ts`): hanya jenis, kode, dan letaknya di kode. Bunyi pesannya dibuang, karena pesan sering mengutip data.
- **Kiriman ke Sentry** (`envelope.ts`): disusun ulang dari nol tepat sebelum dikirim. Apa pun yang dikumpulkan SDK di luar daftar tidak ikut, termasuk setelah SDK-nya diperbarui. Sentry juga diminta tidak menyimpan alamat IP.

Nama model AI tidak ada di telemetry, karena bentuknya tidak bisa dibedakan dari sebuah kunci. Modelnya ada di `ai_usage_events` dengan trace ID yang sama.

ESLint menolak `console`, `pino`, `@sentry/*`, dan `@opentelemetry/*` di kode API, supaya tidak ada jalan lain.

### Menambah sesuatu

1. Tambahkan field atau nama di `packages/telemetry/src`, dengan pola sesempit mungkin.
2. Pakai `log`, `reportError`, `withSpan`, atau `recordMetric` dari `@iuno/telemetry/node`.
3. Kalau ada jalur baru, tambahkan ke `apps/api/src/observability.integration.test.ts` atau `apps/web/lib/telemetry.test.tsx`. Keduanya mengirim data finansial contoh lewat setiap jalur, lalu mencarinya di semua yang keluar dari proses.

## Metrik

| Nama | Artinya |
|---|---|
| `request.duration` | Lama permintaan per alamat dan status. Galat dihitung dari statusnya |
| `job.duration`, `job.delay` | Lama pekerjaan, dan lama menunggu sebelum dimulai |
| `ai.duration`, `ai.tokens`, `ai.cost` | Per penyedia dan tujuan. Biaya dalam dolar, ditanggung pengelola |
| `price.fetch` | Harga yang diminta, per sumber dan hasilnya |
| `price.age` | Umur harga tertua per kelas aset yang dimiliki pengguna, dalam jam |
| `sync.change` | Perubahan dari perangkat, per hasilnya |

## Analitik produk

```bash
pnpm analytics:report        # 30 hari terakhir
pnpm analytics:report 90
```

Perintah ini membaca `DATABASE_URL` dan mencetak ukuran dari PRD bagian 23 beserta target di bagian 3.2. Hampir semuanya dihitung dari data yang sudah ada, seperti rekomendasi, keputusan, dan job.

Hanya empat hal yang perlu dicatat browser, di tabel `product_events`:

| Event | Arti |
|---|---|
| `app_started` | Satu kunjungan, dari Iuno dimuat sampai dimuat lagi |
| `app_crashed` | Sebuah halaman di kunjungan itu gagal tampil |
| `dashboard_shown` | Lama dari membuka Ringkasan sampai angkanya muncul |
| `recommendation_opened` | Rekomendasi itu pertama kali dibuka |

- Nama dan bentuknya dikunci di kontrak dan di database. Tidak ada kolom untuk teks atau nominal.
- Kalau pencatatannya gagal, pengguna tidak merasakan apa-apa. Yang terjadi tanpa koneksi tidak tercatat.
- Event dihapus setelah 400 hari dan ikut terhapus bersama akunnya. Isinya juga ada di [ekspor data](export.md).

Menambah event berarti mengubah `CreateProductEventSchema`, `check` pada tabelnya lewat migration, dan pemberitahuan privasi.
