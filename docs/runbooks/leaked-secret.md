# Rahasia bocor

Password, kunci, token, atau file `.env` terlihat orang lain: di chat, tangkapan layar, log, commit, atau perangkat yang hilang. **Anggap sudah dipakai.** Menghapus pesan atau commit-nya tidak cukup.

## Gejala

- Kamu tahu nilainya pernah terlihat, atau gitleaks di CI gagal.
- Ada sesi, tagihan, atau perubahan yang tidak kamu kenal.

## Pemeriksaan

Sesi yang masih berlaku. Cari alamat atau perangkat yang bukan milikmu:

```sql
select created_at, updated_at, ip_address, user_agent
from auth_sessions
where expires_at > now()
order by updated_at desc;
```

Perubahan dalam seminggu terakhir:

```sql
select occurred_at, actor_type, action, entity_type, entity_id, trace_id
from audit_events
where occurred_at > now() - interval '7 days'
order by occurred_at desc
limit 200;
```

Koneksi ke database sekarang. Yang dari Iuno memakai `iuno_api` dan `iuno_worker`:

```sql
select usename, client_addr, application_name, backend_start, state
from pg_stat_activity
where datname = current_database()
order by backend_start desc;
```

Apakah ada yang masuk ke Git:

```bash
gitleaks git --redact .
```

## Tindakan

1. **Cabut nilai yang lama dulu**, walaupun Iuno mati sebentar.
2. **Ganti**, dengan langkah untuk masing-masing di [daftar rahasia](../secrets.md#langkah-untuk-tiap-rahasia). Kalau seluruh `.env` bocor, urutannya:

   | Urutan | Rahasia | Perintah |
   |---|---|---|
   | 1 | Password database pemilik | Setel ulang di Supabase |
   | 2 | Login API dan job | `pnpm db:create-logins` |
   | 3 | `BETTER_AUTH_SECRET` | Matikan TOTP dulu. Semua perangkat keluar |
   | 4 | Password akunmu, kalau ada tanda orang lain masuk | `pnpm auth:reset-password --remove-other-methods` |
   | 5 | `JOURNAL_ENCRYPTION_KEYS` | `pnpm journal:replace-key` |
   | 6 | `BACKUP_ENCRYPTION_KEY` | `pnpm db:create-backup-key` |
   | 7 | Kunci AI, harga, Google, QStash, Redis | Di situs masing-masing |
   | 8 | `VAPID_PRIVATE_KEY` | `pnpm push:create-key` |

3. **Pasang juga di hosting**, lalu [rilis lagi](../deployment.md#merilis). Deployment lama tetap memakai nilai lamanya.
4. **Kalau ada data yang diubah orang lain**, [pulihkan cadangan](../backup.md#memulihkan) dari sebelum kejadian.
5. **Kalau data orang lain ikut terbuka**, beri tahu mereka. Untuk Iuno yang hanya kamu pakai, ini tidak berlaku.

Mengganti kunci tidak melindungi salinan yang sudah diambil. Orang yang punya cadangan dan kunci lamanya tetap bisa membacanya.

## Verifikasi

1. Nilai lamanya ditolak: login database yang lama gagal, dan kunci penyedia yang lama dijawab 401.
2. `GET /v1/ready` menjawab 200, dan kamu bisa masuk lagi.
3. SQL pertama hanya menunjukkan sesimu yang baru.
4. `gitleaks git --redact .` tidak menemukan apa-apa, atau hanya nilai yang sudah dicabut.
