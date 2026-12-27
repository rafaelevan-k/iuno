# AI terganggu

**Dampak:** rekomendasi tetap dihitung dengan angka yang sama, tetapi dijelaskan dengan kalimat baku Iuno. Assistant belum bisa menjawab. Berlaku untuk OpenAI dan penyedia lain.

## Gejala

- Kesehatan sistem: nama penyedianya "sedang tidak menjawab", atau "Budget AI bulan ini habis".
- Rekomendasi menyebut bahwa penjelasannya ditulis Iuno.

## Pemeriksaan

Hasil permintaan dalam sehari terakhir:

```sql
select provider, model, outcome, count(*) as jumlah, max(created_at) as terakhir, round(avg(duration_ms) / 1000.0, 1) as rata_rata_detik
from ai_usage_events
where created_at > now() - interval '1 day'
group by provider, model, outcome
order by terakhir desc;
```

Biaya bulan ini, dalam rupiah. Kalau biayanya belum diketahui, yang dihitung adalah pesanannya:

```sql
select provider, sum(coalesce(cost, reserved_cost)) as rupiah, count(*) as permintaan
from ai_usage_events
where created_at >= date_trunc('month', now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta'
group by provider;
```

## Tindakan

| `outcome` | Yang dilakukan |
|---|---|
| `unavailable`, `timeout`, `rate_limited` | Tunggu, dan periksa halaman status penyedia. Iuno mencoba lagi setiap kali AI dibutuhkan |
| `quota_exhausted` | Isi saldo atau naikkan batas belanja di situs penyedia |
| `not_authorized` | Kunci ditolak. [Ganti kuncinya](../secrets.md#kunci-ai-dan-harga) |
| `rejected`, `refused`, `truncated`, `invalid_output` | Layanannya menyala, tetapi jawabannya tidak lolos pemeriksaan. Kalau sering, pilih model lain, lalu [evaluasi](../ai.md#evaluasi-dan-gerbang-rilis) yang lama |
| `invalid_request` | Kemungkinan bug atau modelnya berubah. Jalankan evaluasi, lalu perbaiki |

- **Kalau gangguannya lama**, pilih model cadangan dari penyedia lain di Pengaturan > AI. Kamu harus menyetujui penyedia itu dulu, karena datamu akan dikirim ke sana.
- **Kalau budget habis**, naikkan di Pengaturan > AI, atau tunggu tanggal 1.
- **Jangan** melonggarkan pemeriksaan jawaban supaya AI terlihat bekerja. Tanpa AI, Iuno tetap bisa dipakai.

## Verifikasi

1. Ajukan satu pertanyaan ke Assistant dan dapatkan jawaban.
2. SQL pertama menunjukkan `succeeded` di baris terbaru.
3. Kesehatan sistem tidak lagi menyebut AI.

Rekomendasi yang sudah jadi tidak ditulis ulang. Minta yang baru kalau ingin penjelasan dari AI.
