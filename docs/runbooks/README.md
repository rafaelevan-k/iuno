# Runbook

Langkah untuk gangguan yang paling mungkin. Setiap runbook berisi gejala, pemeriksaan, tindakan, dan verifikasi.

**Mulai dari halaman Kesehatan sistem** (`/system-health`). Kalau halamannya tidak bisa dibuka, buka `GET /v1/ready` di alamat API: 200 berarti API dan database menyala, 503 berarti databasenya tidak terjangkau.

| Yang terlihat | Runbook |
|---|---|
| "Sumber harga sedang bermasalah" | [Sumber harga gagal](provider-failure.md) |
| "Harga usang", atau rekomendasi melewati instrumen karena harganya lama | [Data usang](stale-data.md) |
| AI "sedang tidak menjawab", atau budget AI habis | [AI terganggu](ai-outage.md) |
| "Pekerjaan latar belakang berhenti", atau rekomendasi tidak selesai | [Job macet](stuck-jobs.md) |
| Akun belum terhapus, atau muncul lagi | [Penghapusan akun](account-deletion.md) |
| Password, kunci, atau file `.env` dilihat orang lain | [Rahasia bocor](leaked-secret.md) |
| Galat setelah rilis | [Rollback rilis](release-rollback.md) |
| Data hilang atau rusak | [Memulihkan cadangan](../backup.md#memulihkan) |

## Menjalankan perintahnya

- **SQL:** di SQL Editor Supabase. Semuanya hanya membaca, dan waktunya dalam UTC.
- **`pnpm`:** di folder repository, dengan `.env` yang terisi.
- **Trace ID:** menghubungkan sebuah kegagalan dengan log dan jejaknya, lihat [pemantauan](../observability.md#mencari-penyebab-masalah).

Setiap SQL di sini dijalankan oleh `apps/api/src/runbooks.integration.test.ts`, jadi perubahan tabel yang merusaknya ketahuan.
