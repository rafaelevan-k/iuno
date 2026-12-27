# Rollback rilis

Mengembalikan web dan API ke versi sebelumnya. Aturan migration dan yang perlu diingat ada di [deployment](../deployment.md#rollback).

## Gejala

- Alur rilis berhenti di uji asap.
- Galat, halaman kosong, atau angka yang salah sejak rilis terakhir.

## Pemeriksaan

1. Versi mana yang berjalan, dan apa yang gagal:

   ```bash
   pnpm smoke https://iuno.example.com https://iuno-api.example.com
   ```

2. Apakah gangguannya dari kode. Kalau `GET /v1/ready` menjawab 503, databasenya yang tidak terjangkau, dan rollback tidak menolong.
3. Migration terakhir, dan kapan dibuat:

   ```sql
   select id, to_timestamp(created_at / 1000.0) as dibuat
   from drizzle.__drizzle_migrations
   order by created_at desc
   limit 5;
   ```

## Tindakan

| Keadaan | Yang dilakukan |
|---|---|
| Tampilan atau perilaku rusak, data benar | Rollback |
| Salah satu variabel keliru | Betulkan di Vercel, lalu rilis lagi. Deployment lama memakai nilai lama, jadi rollback juga menolong sementara |
| Data rusak oleh kode baru | Rollback dulu supaya berhenti, lalu [pulihkan cadangan](../backup.md#memulihkan) |
| Migration gagal di tengah | Tidak ada yang berubah, karena semuanya satu transaksi. Alur rilis berhenti sebelum kodenya diganti |

**Rollback: web dulu, lalu API.** Database tidak ikut mundur.

```bash
vercel list iuno-web --environment production
vercel list iuno-api --environment production
vercel rollback <alamat deployment web sebelumnya>
vercel rollback <alamat deployment API sebelumnya>
```

Setelah penyebabnya diperbaiki dan dirilis, tayangkan sendiri, API dulu. Vercel tidak memindahkan alamat secara otomatis setelah rollback:

```bash
vercel promote <alamat deployment API baru>
vercel promote <alamat deployment web baru>
```

## Verifikasi

1. Uji asap dengan ID lengkap commit yang seharusnya berjalan:

   ```bash
   pnpm smoke https://iuno.example.com https://iuno-api.example.com <ID lengkap commit>
   ```

2. Masuk, lalu cocokkan total di Ringkasan.
3. Kesehatan sistem tidak menunjukkan pekerjaan yang gagal sejak rollback.
