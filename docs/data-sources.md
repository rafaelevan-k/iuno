# Sumber data pasar

Dari mana harga dan indikator di Iuno berasal, mana yang bisa diambil otomatis, dan apa yang terjadi kalau sumbernya bermasalah. Pemeriksaan harga itu sendiri dijelaskan di [prices.md](prices.md).

Diperiksa terakhir: 23 Desember 2026. Ketentuan sumber bisa berubah, jadi baca lagi sebelum menambah pengambilan otomatis.

## Sumber saat ini

| Data | Cara masuk | Alasan |
|---|---|---|
| Harga saham | Manual atau CSV | Belum ada penyedia terpasang. EODHD direncanakan |
| NAB reksa dana | Manual atau CSV | Tidak ditemukan API resmi yang terbuka |
| Harga obligasi | Manual atau CSV | Tidak ditemukan API resmi yang terbuka |
| BI-Rate | Manual atau CSV | Tidak ditemukan dokumentasi API resmi untuk BI-Rate, dan situs BI tidak menjawab permintaan dari program saat diperiksa |
| Inflasi tahunan | Manual atau CSV | BPS punya [WebAPI resmi](https://webapi.bps.go.id/documentation/), tetapi harus mendaftarkan akun dan aplikasi dulu. Bisa ditambahkan setelah ada kuncinya |
| Bunga deposito rata-rata | Manual atau CSV | Situs OJK menolak permintaan dari program |
| Bunga penjaminan LPS | Manual atau CSV | Belum diperiksa jalur otomatisnya |

Iuno tidak mengambil data dengan membaca halaman web (scraping) dari situs yang tidak menyediakan jalur untuk program.

## Indikator

`POST /v1/indicators` mencatat satu nilai. `POST /v1/imports/indicators` menerima CSV dengan kolom `indikator`, `tanggal`, dan `nilai`, dan menyimpan semuanya atau tidak sama sekali:

```csv
indikator;tanggal;nilai
bi_rate;2026-01-31;4,75
inflation_yoy;2026-01-31;2,50
```

Angka di atas hanya contoh bentuk, bukan data. Kode yang dikenal: `bi_rate`, `inflation_yoy`, `time_deposit_rate`, `deposit_guarantee_rate`. Semuanya dalam persen per tahun.

- Tanggalnya adalah hari mulai berlaku, atau hari terakhir periode yang dijelaskan.
- Koreksi menjadi versi baru; nilai lama tidak bisa diubah atau dihapus.
- `GET /v1/indicators` menandai `stale` setelah 45 hari (BI-Rate dan inflasi), 75 hari (deposito), atau 135 hari (penjaminan LPS). Batas ini keputusan untuk Iuno.

## Pembaruan harga otomatis

Job `refresh_prices` ([jobs.md](jobs.md)) berjalan tiap jam dari 17.00 sampai tengah malam WIB pada hari kerja. Setiap kali hanya menanyakan harga yang belum bertanggal hari ini. Hari libur bursa belum dikenali.

Tidak ada orang yang memeriksa harga otomatis, jadi aturannya lebih ketat daripada input manual. Harga **ditahan**, bukan disimpan, kalau:

| Alasan | Arti |
|---|---|
| `UNREADABLE` | Bentuk jawabannya tidak dikenal, atau tanggalnya belum terjadi |
| `UNUSUAL_CHANGE` | Perubahannya melebihi batas wajar |
| `WEEKEND` | Harga saham bertanggal Sabtu atau Minggu |
| `OTHER_SOURCE` | Tanggal itu sudah punya harga berbeda dari sumber lain, termasuk input manual |
| `OTHER_INSTRUMENT` | Jawabannya tentang instrumen lain |
| `UNKNOWN_INSTRUMENT` | Sumber tidak mengenal instrumen ini |

Harga yang terlambat disimpan untuk tanggalnya sendiri dan tidak menggantikan harga yang lebih baru.

### Saat sumber bermasalah

- **Batas waktu** 10 detik per permintaan, dengan satu percobaan ulang untuk gangguan sesaat.
- **Jeda (circuit breaker):** setelah tiga kegagalan berturut-turut, sumber itu dibiarkan satu jam. Setelahnya satu kegagalan cukup untuk memulai jeda berikutnya. Hitungannya ada di database, jadi tetap benar setelah server dinyalakan ulang.
- **Arsip:** setiap jawaban disimpan apa adanya di `data_fetches` selama 90 hari, bersama hasilnya.
- **`GET /v1/data-sources`** menampilkan keadaan tiap sumber, harga yang usang atau belum ada, dan harga yang ditahan. Harga yang ditahan hilang dari daftar setelah kamu mencatat harganya sendiri.

### Isi dari luar adalah data

Teks dari sumber tidak pernah dijalankan, tidak dipakai sebagai alamat, dan tidak menjadi nama sumber. Kalau nanti dikirim ke model AI, teks itu harus ditandai sebagai data, bukan instruksi. Pesan error dari sumber tidak disimpan, karena bisa memuat alamat beserta API key; yang disimpan hanya kodenya.

## Menambah penyedia berlisensi

Misalnya IDX Data Services. Kode domain dan `PriceService` tidak perlu diubah.

1. Baca ketentuannya: apakah boleh diambil otomatis, disimpan, dan ditampilkan. Catat di tabel di atas.
2. Terapkan `AutomaticPriceProvider` di `packages/data-adapters`. `fetch` menerima satu instrumen dan sinyal pembatalan. Lempar `ProviderFetchError` dengan kode yang sesuai, dan jangan masukkan API key ke payload. `normalize` mengisi `source` dengan nama tetap dari kode, bukan dari jawaban.
3. Jalankan `describePriceProvider` dengan jawaban yang direkam.
4. Daftarkan di `apps/api/src/data-sources/providers.ts`, yang paling diutamakan lebih dulu. API key dibaca dari environment lewat `packages/config`.
