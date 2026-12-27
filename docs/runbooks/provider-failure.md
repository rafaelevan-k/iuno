# Sumber harga gagal

**Dampak:** harga tidak diperbarui sendiri. Harga terakhir tetap dipakai dengan tanggalnya, dan rekomendasi melewati instrumen begitu harganya usang. Tidak ada data yang hilang.

## Gejala

- Kesehatan sistem: "Sumber harga sedang bermasalah".
- Pengaturan > Sumber data: sumbernya dijeda, atau kuota hari ini habis.

## Pemeriksaan

Jawaban sumber dalam sehari terakhir:

```sql
select provider, outcome, reason, count(*) as jumlah, max(received_at) as terakhir
from data_fetches
where received_at > now() - interval '1 day'
group by provider, outcome, reason
order by terakhir desc;
```

Tidak ada baris sama sekali pada hari kerja berarti pekerjaannya tidak berjalan. Lanjut ke [job macet](stuck-jobs.md).

## Tindakan

Setelah tiga kegagalan berturut-turut, Iuno berhenti bertanya selama satu jam, lalu mencoba lagi sendiri. Jangan menyalakan ulang API untuk mempercepatnya, karena hitungannya ada di database.

| `reason` | Yang dilakukan |
|---|---|
| `TIMEOUT`, `UNAVAILABLE` | Tunggu. Kalau lebih dari sehari, periksa halaman status penyedia |
| `RATE_LIMITED` | Tunggu sampai kuota dihitung ulang, pukul 07.00 WIB. Kalau sering, samakan `EODHD_CALLS_PER_DAY` dengan paketmu |
| `UNAUTHORIZED` | Kunci ditolak atau habis masa berlakunya. [Ganti `EODHD_API_KEY`](../secrets.md#kunci-ai-dan-harga) |
| `BAD_RESPONSE`, `UNREADABLE` | Bentuk jawabannya berubah. Adapter di `packages/data-adapters` perlu diperbaiki. Sampai itu, catat harganya sendiri |
| `UNKNOWN_INSTRUMENT` | Kode instrumennya salah, atau sudah tidak diperdagangkan. Betulkan di halaman instrumen |
| `UNUSUAL_CHANGE`, `OTHER_SOURCE`, `WEEKEND`, `OTHER_INSTRUMENT` | Sumbernya sehat, tetapi harganya ditahan. Lihat [data usang](stale-data.md) |

Kalau harga dibutuhkan sekarang, catat sendiri di halaman instrumen atau impor CSV di `/explore/import`.

## Verifikasi

1. Setelah masa jedanya lewat, tekan **Perbarui harga sekarang** di Kesehatan sistem.
2. Jalankan lagi SQL di atas. Baris terbarunya `stored` atau `unchanged`.
3. Kesehatan sistem tidak lagi menyebut sumber harga.
