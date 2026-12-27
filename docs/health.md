# Kesehatan sistem

Langkah untuk setiap gangguan ada di [runbook](runbooks/README.md).

Dua endpoint menjawab "apakah Iuno berjalan dengan baik?" untuk pengguna yang sedang masuk. Keduanya hanya membaca.

| Endpoint | Isi |
|---|---|
| `GET /v1/data-health` | Umur dan kualitas data per sumber |
| `POST /v1/data-health/refresh` | Meminta harga baru sekarang |
| `GET /v1/system-health` | Yang gagal, yang menunggu, dan yang bekerja kurang dari seharusnya |
| `POST /v1/system-health/jobs/:id/retry` | Mencoba lagi satu [job](jobs.md) yang sudah menyerah |

Kalau databasenya mati, keempatnya menjawab 503. Untuk memeriksanya ada `GET /v1/ready`, dan yang terjadi di web dijelaskan di [api-performance.md](api-performance.md#saat-ada-yang-terganggu).

Halaman **Kesehatan sistem** (`/system-health`) menampilkan keduanya, ditambah perubahan yang masih menunggu di perangkat. Setiap masalah disertai dampak dan yang bisa dilakukan. Fitur yang belum diatur di server dipisah dan tidak dihitung sebagai masalah. Kalau salah satu pemeriksaan gagal, bagian itu tertulis "Belum bisa dicek", bukan "Baik".

## Data

- **`providers`**: sumber yang ditanya otomatis, dengan keadaannya, hasil tujuh hari terakhir, dan kuota hari ini. Artinya dijelaskan di [data-sources.md](data-sources.md).
- **`prices.sources`**: asal harga yang sedang dipakai, termasuk yang dicatat manual, dengan tanggal tertua dan terbarunya. Nama instrumennya ada di `GET /v1/data-sources`.
- **`heldCount`** berhenti menghitung di 100.

### Meminta harga baru

Pekerjaannya sama dengan `refresh_prices` yang berjalan sendiri: hanya menanyakan yang belum ada, dalam batas kuota. `refresh.status` memberi tahu apakah bisa diminta sekarang.

| `refresh.status` | Jawaban kalau tetap diminta |
|---|---|
| `available` | 202, dan mulai berjalan |
| `running` | 202, dengan pekerjaan yang sama |
| `too_soon` | 429 dengan `Retry-After`. Jaraknya 15 menit sejak yang terakhir selesai, juga yang dimulai Iuno sendiri |
| `paused`, `quota_used_up`, `no_source` | 409, karena tidak akan ada hasilnya |

## Sistem

`degraded` kosong kalau semuanya berjalan. Pilihan pengguna sendiri, seperti mematikan AI atau belum memberi izin, tidak dihitung.

| Nilai | Artinya |
|---|---|
| `background_work_stopped` | Tidak ada pekerjaan berkala yang dimulai selama 2 jam, atau ada job yang terlambat lebih dari 10 menit. Dengan QStash, periksa schedule di konsol Upstash. Schedule yang lebih jarang dari sekali sejam juga memunculkan ini |
| `price_source_down` | Ada sumber harga yang diberi jeda. Harga terakhir tetap dipakai dan ditandai kalau sudah lama |
| `ai_unavailable` | AI tidak bisa ditanya. `ai.obstacle` menyebut sebabnya, termasuk budget yang habis |
| `ai_provider_failing` | Permintaan terakhir ke penyedia AI, dalam 24 jam terakhir, tidak dijawab |
| `journal_unavailable` | `JOURNAL_ENCRYPTION_KEYS` belum diisi |
| `push_unavailable` | Kunci notifikasi perangkat belum dibuat |

### Mencoba lagi job yang gagal

Satu permintaan memberi satu percobaan. Kalau gagal lagi, job itu kembali ke daftar dan bisa dicoba lagi setelah satu menit.

| `retry` | Artinya |
|---|---|
| `available` | Bisa dicoba |
| `too_soon` | Baru saja gagal. Bisa lagi pada `retryAvailableAt` |
| `ask_again` | Pengguna sudah diberi tahu dan memulainya dari tempat asalnya: rekomendasi, pertanyaan ke Assistant, dan ekspor |
| `pointless` | Isi job-nya yang salah, atau jenisnya tidak dikenal lagi |

`recoveredAt` terisi kalau pekerjaan berkala yang sama sudah berhasil setelahnya, jadi tidak perlu ditindaklanjuti.

## Yang tidak pernah ditampilkan

Hanya kode, jumlah, dan waktu. Isi job, jawaban sumber, isi perubahan yang ditolak, pesan error, dan SQL tetap di server. Kode yang tidak berbentuk kode tampil sebagai `UNEXPECTED`. `traceId` menghubungkan sebuah job dengan permintaan yang memulainya, [log, jejak audit, dan panggilan AI](observability.md#mencari-penyebab-masalah).

Job milik pengguna lain tidak terlihat. Job untuk data bersama, seperti harga, terlihat oleh semua pengguna.
