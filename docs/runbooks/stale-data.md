# Data usang

**Dampak:** nilai portofolio memakai harga lama yang ditandai tanggalnya, dan rekomendasi melewati instrumen itu. Rekomendasi tidak pernah diam-diam memakai harga usang.

## Gejala

- Kesehatan sistem: "Harga usang" atau "Belum ada harga" lebih dari nol.
- Rekomendasi melewati sebuah instrumen karena harganya terlalu lama.

## Pemeriksaan

Harga terbaru setiap instrumen yang pernah ditransaksikan, yang tertua lebih dulu:

```sql
select i.symbol, i.name, i.asset_class, max(m.as_of) as harga_terakhir, (now() at time zone 'Asia/Jakarta')::date - (max(m.as_of) at time zone 'Asia/Jakarta')::date as umur_hari
from instruments i
left join market_snapshots m on m.instrument_id = i.id
where i.merged_into_id is null
  and exists (select 1 from transactions t where t.instrument_id = i.id and t.voided_at is null)
group by i.id
order by harga_terakhir nulls first;
```

Usang berarti lebih dari 5 hari untuk saham dan reksa dana, 14 untuk obligasi negara, dan 30 untuk obligasi korporasi, kecuali `PRICE_MAX_AGE_DAYS` mengubahnya.

Harga yang datang tetapi ditahan dalam sebulan terakhir:

```sql
select i.symbol, f.provider, f.reason, max(f.received_at) as terakhir
from data_fetches f
left join instruments i on i.id = f.instrument_id
where f.outcome = 'held' and f.received_at > now() - interval '30 days'
group by i.symbol, f.provider, f.reason
order by terakhir desc;
```

## Tindakan

| Penyebab | Yang dilakukan |
|---|---|
| Reksa dana atau obligasi | Memang tidak punya sumber otomatis. Catat harganya di halaman instrumen, atau impor CSV di `/explore/import` |
| Saham, dan sumbernya gagal | Ikuti [sumber harga gagal](provider-failure.md) |
| Ditahan karena `UNUSUAL_CHANGE` | Cocokkan dengan situs bursa. Kalau ada pemecahan saham, catat [aksi korporasinya](../corporate-actions.md) dulu. Kalau harganya benar, catat sendiri |
| Ditahan karena `OTHER_SOURCE` | Tanggal itu sudah punya harga lain. Kalau yang tersimpan salah, catat koreksinya |
| Bursa libur | Tidak perlu apa-apa sampai batas harinya lewat |
| Saham yang tidak diperdagangkan lagi | Catat harga terakhir yang kamu percaya, dengan tanggalnya yang sebenarnya |

Jangan mengisi tanggal hari ini untuk harga lama, dan jangan menaikkan `PRICE_MAX_AGE_DAYS` supaya tandanya hilang. Keduanya membuat rekomendasi memakai harga yang salah.

## Verifikasi

1. SQL pertama menunjukkan umur dalam batasnya.
2. "Harga usang" di Kesehatan sistem berkurang.
3. Rekomendasi baru tidak lagi melewati instrumen itu karena harganya. Rekomendasi lama tidak berubah, karena memakai harga saat itu.
