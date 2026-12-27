# Job macet

**Dampak:** harga tidak diperbarui, pengingat terlambat, dan rekomendasi atau jawaban Assistant tertahan. Yang kamu catat sendiri tetap tersimpan.

## Gejala

- Kesehatan sistem: "Pekerjaan latar belakang berhenti", atau sebuah pekerjaan gagal.
- Rekomendasi berhenti di tengah progresnya.

## Pemeriksaan

Keadaan antrean:

```sql
select type, status, count(*) as jumlah, min(run_after) as paling_lama_menunggu, max(finished_at) as terakhir_selesai
from jobs
group by type, status
order by status, type;
```

Yang terlambat atau pekerjanya hilang:

```sql
select id, type, status, attempts, max_attempts, run_after, locked_until, error_code, trace_id
from jobs
where (status = 'queued' and run_after < now() - interval '10 minutes')
   or (status = 'running' and locked_until < now())
order by run_after;
```

Yang sudah menyerah dalam seminggu terakhir, dengan kode setiap percobaannya:

```sql
select j.type, j.trace_id, a.number, a.error_code, a.started_at, a.finished_at
from jobs j
join job_attempts a on a.job_id = j.id
where j.status = 'dead' and j.finished_at > now() - interval '7 days'
order by j.finished_at desc, a.number;
```

## Tindakan

| Yang terlihat | Yang dilakukan |
|---|---|
| Banyak yang terlambat, tidak ada yang selesai | Tidak ada yang memulai pekerjaan. Dengan `JOB_DRIVER=local`, pastikan proses API menyala. Dengan `qstash`, periksa jadwal tiap 5 menit dan pesan yang gagal di konsol Upstash |
| QStash mengirim, tetapi ditolak 401 | Kunci tanda tangannya berbeda. [Pasang yang baru](../secrets.md#qstash) |
| `running` dengan `locked_until` yang sudah lewat | Pekerjanya mati. Pemeriksaan berkala mengembalikannya ke antrean sendiri, paling lama 5 menit |
| `dead` | Perbaiki penyebabnya menurut kodenya, lalu tekan **Coba lagi** di Kesehatan sistem |
| Rekomendasi, pertanyaan, atau ekspor yang gagal | Mulai lagi dari halamannya |
| Kode `08…`, `53…`, atau `57…` | Databasenya sempat tidak terjangkau atau penuh. Periksa Supabase |

Jangan mengubah tabel `jobs` lewat SQL. Setiap job aman diulang, tetapi hanya lewat tombol atau pemeriksaan berkala.

## Verifikasi

1. SQL kedua tidak menghasilkan baris.
2. Pada SQL pertama, `terakhir_selesai` lebih baru dari perbaikanmu.
3. Kesehatan sistem menunjukkan "Terakhir dimulai" beberapa menit yang lalu.
