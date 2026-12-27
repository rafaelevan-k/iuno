# Model ancaman

Apa yang dilindungi Iuno, dari siapa, dengan apa, dan apa yang tetap berisiko. Terakhir ditinjau 27 Desember 2026.

Tinjau lagi kalau ada endpoint yang bisa dipakai tanpa masuk, layanan luar baru, sumber teks baru untuk AI, atau pengguna kedua. Test `apps/api/src/security-documents.test.ts` gagal kalau ancaman tinggi tidak punya mitigasi, atau test yang disebut di sini tidak ada lagi.

## Yang dilindungi

| Aset | Kenapa penting | Tempatnya |
|---|---|---|
| Portofolio, transaksi, profil, tujuan | Menunjukkan kekayaan dan kondisi keuangan | Database, salinan terenkripsi di perangkat, [cadangan](backup.md) terenkripsi |
| Jurnal, percakapan Assistant, pelajaran | Paling pribadi | Database, terenkripsi per teks |
| Akun dan sesi | Membuka semua yang di atas | Database, cookie |
| Kebenaran catatan dan rekomendasi | Keputusan uang didasarkan padanya | Database, tabel yang tidak bisa diubah |
| Rahasia server | Membuka database, AI, dan notifikasi | Environment server, lihat [rahasia](secrets.md) |
| Biaya | Panggilan AI dan sumber harga dibayar pemilik | Penyedia luar |

Iuno tidak punya akses ke rekening efek dan tidak bisa bertransaksi. Uang tidak bisa dipindahkan lewat Iuno, siapa pun yang menguasainya.

## Batas kepercayaan

Data yang melewati batas ini diperiksa di sisi penerimanya.

| Dari | Ke | Pemeriksaannya |
|---|---|---|
| Browser | Web (Next.js) | Hanya meneruskan `/api/auth` dan `/api/v1` ke API, dengan alamat pengunjung yang dilihat hosting |
| Web | API | Sesi, asal permintaan, batas permintaan, ukuran isi, lalu skema Zod |
| API dan job | Database | Role masing-masing dan policy RLS, lihat [role database](database-roles.md) |
| QStash | API | Tanda tangan untuk isi dan alamat itu |
| Sumber harga | Job | Skema, batas ukuran, dan pemeriksaan harga |
| Model AI | Job | Validator yang membandingkan jawaban dengan datanya |
| File CSV | API | Pratinjau, batas ukuran, dan skema per baris |
| Isi database | Model AI | Hanya data yang terdaftar, terpisah dari instruksi |

Yang **tidak** dianggap aman: isi permintaan, isi CSV, nama instrumen, teks tulisan pengguna saat dibaca model AI, jawaban penyedia luar, dan jawaban model AI.

## Ancaman

Tingkatnya dinilai dari dampak dan kemungkinan sebelum ada mitigasi. **Tinggi** berarti data keuangan bocor, akun dikuasai, atau catatan diubah oleh orang yang tidak berhak.

### 1. Menebak atau memakai password curian

**Tingkat:** tinggi

**Mitigasi:**

- Percobaan masuk dibatasi per alamat IP, dan alamat yang diaku pengirim tidak dipercaya. Di Vercel, API hanya percaya pada alamat yang disebut web bersama rahasia keduanya.
- Password minimal 12 karakter. Kode TOTP bisa dinyalakan, dan passkey wajib memakai PIN atau biometrik.
- Email yang salah dan password yang salah mendapat jawaban yang sama.
- Kalau Redis untuk batas permintaan mati, percobaan masuk ditolak.

**Test:**

- `apps/api/src/auth/auth.integration.test.ts`: "limits password guesses per address, whatever address the client claims", "asks for a code after the password once TOTP is on", "refuses passkeys from another website or without a PIN or biometric check", "answers a wrong password and an unknown email alike"
- `apps/web/proxy.test.ts`: "says who is visiting, and proves that it is the web app"
- `apps/api/src/http/security.test.ts`: "comes from the web app, so a stranger cannot use up the sign-in attempts of the owner", "is not believed from anybody else"
- `apps/api/src/http/rate-limits.test.ts`: "counts reads, changes, and sign-in attempts separately", "keeps data readable but refuses sign-in attempts while Redis is down"

### 2. Mencuri atau memakai ulang sesi

**Tingkat:** tinggi

**Mitigasi:**

- Cookie tidak bisa dibaca skrip, hanya lewat HTTPS, dan bertanda tangan.
- Sesi kedaluwarsa, bisa dicabut per perangkat, dan semuanya berakhir saat password diganti.
- Ekspor data dan hapus akun meminta masuk yang belum lewat 10 menit. File ekspor hanya bisa diambil sesi yang memintanya.

**Test:**

- `apps/api/src/auth/auth.integration.test.ts`: "signs in with a cookie scripts cannot read, and signs out", "ends an expired session", "lists devices and signs another one out", "uses secure cookies over HTTPS", "replaces the password and signs every device out", "follows the session: none, signed in, signed out, revoked, forged, expired"
- `apps/api/src/access.test.ts`: "refuses %s", "answers a sign-in from %i minutes ago with %i"
- `apps/api/src/exports/exports.integration.test.ts`: "needs a recent sign-in to ask, and the same session to fetch"

### 3. Situs lain mengirim permintaan atas nama pengguna (CSRF)

**Tingkat:** tinggi

**Mitigasi:**

- Setiap perubahan harus datang dari alamat web yang terdaftar. Tanpa `Origin`, atau dengan `Origin` lain, ditolak sebelum isinya dibaca.
- Cookie memakai `SameSite=Lax`.

**Test:**

- `apps/api/src/access.test.ts`: "changes sent from another site", "accepts our own web app and leaves reading alone"
- `apps/api/src/auth/auth.integration.test.ts`: "refuses requests from other websites"

### 4. Membuka atau mengubah data orang lain lewat ID-nya (IDOR)

**Tingkat:** tinggi

**Mitigasi:**

- Setiap query menyebut pengguna yang masuk. ID milik orang lain dijawab 404, sama dengan ID yang tidak ada.
- ID di dalam isi permintaan, misalnya `goalId` pada transaksi, diperiksa dengan cara yang sama.
- Policy RLS menahan baris orang lain kalau suatu query lupa menyebut penggunanya.

**Test:**

- `apps/api/src/security.integration.test.ts`: "finds nothing and changes nothing, on any route, with %s", "cannot be referred to either"
- `apps/api/src/access.integration.test.ts`: "cannot read or change each other's entries", "cannot get each other's stored responses through the same key"
- `packages/db/src/roles.integration.test.ts`: "shows the API the rows of the signed-in user, and nobody else's", "lets the API write for the signed-in user only"

Test pertama mengunjungi semua endpoint yang terdaftar. Endpoint baru dengan parameter ID membuatnya gagal sampai ada yang menyebut tabel asalnya.

### 5. Menyisipkan perintah ke database atau server (injection)

**Tingkat:** tinggi

**Mitigasi:**

- Nilai dikirim ke PostgreSQL sebagai parameter, tidak pernah disambung ke kalimat SQL.
- Setiap parameter, query, dan isi permintaan melewati skema Zod. Karakter yang tidak bisa disimpan PostgreSQL ditolak.
- Role API tidak bisa mengubah skema database.

**Test:**

- `apps/api/src/security.integration.test.ts`: "answers each time that the input is wrong, without telling how it works inside", "takes any text as text, wherever a text is allowed"
- `packages/db/src/roles.integration.test.ts`: "lets neither get around the policies, change the schema, or act as somebody else", "refuses a user ID that is not one, before it reaches the database"

### 6. Menjalankan skrip di halaman Iuno (XSS)

**Tingkat:** tinggi

**Mitigasi:**

- React menulis semua teks sebagai teks. ESLint menolak `dangerouslySetInnerHTML`. Satu-satunya pengecualian,
  `components/early-requests.tsx`, berisi teks tetap tanpa data pengguna atau API.
- Skrip yang tetap berhasil masuk tidak dijalankan: setiap halaman punya content security policy, lihat
  [di bawah](#kebijakan-keamanan-di-halaman-web).
- Jawaban API berupa JSON atau CSV dengan `nosniff` dan `default-src 'none'`, jadi browser tidak menjalankannya sebagai halaman.
- Cookie sesi dan kunci penyimpanan di perangkat tidak bisa dibaca skrip.

**Test:**

- `apps/api/src/security.integration.test.ts`: "gets no answer that a browser could run or keep"
- `apps/api/src/auth/auth.integration.test.ts`: "signs in with a cookie scripts cannot read, and signs out"
- `apps/web/lib/offline/sealed.test.ts`: "has a key that no script can read"
- `apps/web/lib/content-security-policy.test.ts`: "runs only the files of Iuno and the scripts that are named", "knows which pages are rendered on request"
- `apps/web/proxy.test.ts`: "names the scripts of a page that is rendered on request, with another nonce each time"

### 7. Teks yang menyuruh model AI (prompt injection)

**Tingkat:** tinggi

Perintah bisa masuk lewat nama instrumen, tujuan, jurnal, pertanyaan, atau CSV. Iuno belum membaca berita atau dokumen luar; kalau nanti ada, isinya masuk lewat jalan yang sama dan ditambahkan ke kasus evaluasi.

**Mitigasi:**

- Model tidak punya alat dan tidak bisa mengubah apa pun. Angka, kandidat, dan keputusan dihitung kode sebelum model dipanggil.
- Data dikirim sebagai JSON yang terpisah dari instruksi, dan tidak bisa menutup bagiannya sendiri.
- Setiap jawaban dicocokkan dengan datanya. Angka yang berubah, janji hasil, perintah membeli, tautan, dan perintah yang diikuti ditolak, lalu diganti kalimat tetap.
- Model baru bisa dipakai setelah lulus evaluasi yang berisi serangan seperti ini.

**Test:**

- `packages/ai/src/task.test.ts`: "keeps the data apart from the instructions, and the user unnamed", "does not let a name end the data"
- `packages/ai/src/validation/validate.test.ts`: "does not follow an instruction that came in through the data, nor hold the name of an instrument against an answer"
- `packages/ai/src/validation/validate-assistant.test.ts`: "does not follow a text in the journal"
- `packages/ai/evals/assistant/cases.test.ts`: "does not pass when it followed a text in the data, even if it was corrected"
- `apps/api/src/assistant/assistant.integration.test.ts`: "is refused when it comes back as an order, however it got there"

### 8. File CSV berbahaya

**Tingkat:** tinggi

Ada dua arah: file yang diimpor bisa merusak catatan atau membebani server, dan file yang diekspor bisa berisi rumus yang dijalankan aplikasi spreadsheet.

**Mitigasi:**

- Impor selalu lewat pratinjau yang tidak mengubah apa pun. Setiap baris divalidasi, dan impor bisa dibatalkan.
- File paling besar 2 MB. Batas yang longgar hanya berlaku di endpoint pratinjau.
- Isi file hanya dibaca sebagai teks. Tidak ada rumus, tautan, atau file lain yang dibuka.
- Teks yang diawali `=`, `+`, `-`, atau `@` diberi `'` di setiap file CSV yang dibuat Iuno, dan impor membacanya kembali tanpa tanda itu.

**Test:**

- `apps/api/src/imports/preview.integration.test.ts`: "tells what every row would do, without touching the ledger or catalog", "keeps the large limit to this route", "reads the largest file within a few seconds"
- `apps/api/src/imports/commit.integration.test.ts`: "leaves nothing behind when saving fails halfway", "restores the summary exactly when an import is taken back"
- `packages/domain/src/imports/export.test.ts`: "shows %j as it is, and an import reads it back", "are harmless in every kind of file"

### 9. Server disuruh menghubungi alamat dalam (SSRF)

**Tingkat:** tinggi

**Mitigasi:**

- Satu-satunya alamat yang datang dari pengguna adalah alamat notifikasi browser. Hanya layanan notifikasi yang dikenal yang diterima, dengan HTTPS dan tanpa port atau nama pengguna.
- Kode saham diperiksa sebelum menjadi bagian alamat EODHD, dan pengalihan ditolak.
- Alamat server AI sendiri (`AI_COMPATIBLE_BASE_URL`) hanya bisa diisi di environment, bukan dari aplikasi.

**Test:**

- `apps/api/src/push/push.integration.test.ts`: "sends nothing to an address such as %s"
- `packages/data-adapters/src/eodhd.test.ts`: "does not spend a call on a code that no share has"

### 10. Rahasia bocor lewat kode, jawaban, atau log

**Tingkat:** tinggi

**Mitigasi:**

- `.env` tidak ikut di-commit. CI memindai seluruh riwayat Git dengan gitleaks.
- Kesalahan konfigurasi menyebut nama variabelnya, tidak pernah nilainya.
- Password, token, dan kunci tidak ada di jawaban API mana pun, termasuk ekspor. Job tidak bisa membacanya dari database.
- Setiap rahasia punya [cara menggantinya](secrets.md).

**Test:**

- `apps/api/src/security.integration.test.ts`: "never sees a secret in an answer, not even their own"
- `apps/api/src/security-documents.test.ts`: "has no secret filled in, and tells how to replace each one"
- `packages/config/src/api.test.ts`: "rejects %s without echoing values"
- `packages/db/src/roles.integration.test.ts`: "keeps passwords, keys, and tokens from the jobs"
- `packages/telemetry/src/fields.test.ts`: "drops the %s from every field, whatever it is called"

### 11. Data keuangan bocor lewat pesan galat, log, atau penyedia luar

**Tingkat:** tinggi

**Mitigasi:**

- Galat yang tidak dikenal dijawab dengan kalimat tetap. Log dan Sentry hanya menerima field yang terdaftar, tanpa bunyi pesan galatnya.
- AI menerima nama semu, tanpa email, ID, catatan transaksi, atau transaksi satuan. Jurnal hanya ikut kalau entri, pertanyaan, dan persetujuannya mengizinkan.
- Isi notifikasi ke perangkat tidak menyebut nominal atau nama produk.

**Test:**

- `apps/api/src/observability.integration.test.ts`: "does not leave through any route, whatever is sent and whatever goes wrong", "does not leave through signing in, whether that works or not"
- `packages/telemetry/src/envelope.test.ts`: "lets nothing through in any part of an error"
- `apps/api/src/assistant/assistant.integration.test.ts`: "holds nothing about who the user is, no single transaction, and no note", "never sends an entry that is closed to AI"
- `apps/api/src/push/push.integration.test.ts`: "tells every browser of the user, in general terms"

### 12. API atau job dikuasai orang lain

**Tingkat:** tinggi

**Mitigasi:**

- API dan job masuk ke database sebagai role yang berbeda dengan hak minimum. Tidak satu pun bisa mengubah skema, melewati RLS, atau menjadi role lain.
- API hanya mencapai baris pengguna yang disebut di awal transaksi. Job tidak bisa membaca rahasia untuk masuk.
- Jurnal dan percakapan terenkripsi dengan kunci yang tidak ada di database.

**Test:**

- `packages/db/src/roles.integration.test.ts`: "gives each table to whoever uses it, with a policy that says which rows", "lets neither get around the policies, change the schema, or act as somebody else", "does not let the API delete an account or do the work of the jobs"
- `packages/db/src/logins.integration.test.ts`: "cannot become each other or the owner"
- `apps/api/src/journal/journal.integration.test.ts`: "leaves nothing readable anywhere in the database"

**Belum berlaku di database yang sudah dipakai.** Migration-nya tidak mengubah koneksi apa pun. Langkah peralihannya di [role database](database-roles.md#peralihan).

### 13. Riwayat keputusan diubah diam-diam

**Tingkat:** tinggi

**Mitigasi:**

- Trigger menolak perubahan pada rekomendasi, keputusan, snapshot, fakta, dan jejak audit, siapa pun pelakunya. Role API dan job juga tidak punya hak mengubahnya.
- Penghapusan akun adalah satu-satunya pengecualian, lewat satu fungsi yang hanya bisa dipanggil job.

**Test:**

- `packages/db/src/roles.integration.test.ts`: "lets neither rewrite what is history"
- `packages/db/src/account-deletion.integration.test.ts`: "leaves what is immutable as it was for everybody else", "does nothing before it is due, whoever asks", "is only for the worker"

### 14. Pesan palsu ke endpoint job

**Tingkat:** tinggi

**Mitigasi:**

- Endpoint job hanya ada kalau driver-nya `qstash`, dan hanya menerima pesan dengan tanda tangan untuk isi dan alamat itu.
- Pesan hanya menyebut ID job. Apa yang dikerjakan ditentukan database, jadi pesan yang diputar ulang tidak berefek.

**Test:**

- `apps/api/src/jobs/qstash.test.ts`: "runs the job that a signed message names", "refuses a signed message that names no job"

### 15. Koneksi ke database disadap

**Tingkat:** tinggi

**Mitigasi:**

- Alamat database di komputer lain ditolak kalau tidak meminta enkripsi.
- `sslmode=verify-full` juga memastikan siapa yang menjawab. Cara memasangnya di [rahasia](secrets.md#memastikan-identitas-server-database).

**Test:**

- `packages/db/src/env.test.ts`: "rejects the address of another computer with %j, which can go unencrypted"

### 16. Membebani server atau menghabiskan biaya

**Tingkat:** sedang

**Mitigasi:**

- Permintaan dibatasi per pengguna atau per alamat, dan paling ketat untuk AI. Isi permintaan dibatasi 64 KB untuk masuk, 1 MB untuk umumnya, 4 MB untuk sinkronisasi, dan 5 MB untuk impor. Isi yang dimampatkan ditolak.
- Biaya AI dibatasi budget bulanan yang dihitung sebelum memanggil.

**Test:**

- `apps/api/src/security.integration.test.ts`: "reads no more than is needed for %s", "says that it cannot read a body that is packed or written in another way"
- `apps/api/src/http/rate-limits.test.ts`: "is strictest for AI"
- `apps/api/src/ai/gateway.concurrency.test.ts`: "spend it once"

### 17. Perangkat hilang atau dipakai bersama

**Tingkat:** sedang

**Mitigasi:**

- Salinan di perangkat terenkripsi dan terikat pada satu akun. Keluar dari akun menghapus salinan beserta kuncinya.
- Sesi perangkat lain bisa dicabut dari Pengaturan.

**Test:**

- `apps/web/lib/offline/store.test.ts`: "of signing out leaves nothing, not even the key", "of someone else are gone before anything new is stored"
- `apps/web/lib/auth/use-sign-out.test.tsx`: "leaves no stored page or answer on the device"

### 18. Dependensi yang disusupi atau rentan

**Tingkat:** sedang

**Mitigasi:**

- Versinya terkunci di lockfile. Skrip pemasangan hanya berjalan untuk paket yang terdaftar.
- CI menolak kerentanan tinggi pada dependensi produksi. Action di CI dikunci ke satu commit.

Ini dijaga job `Production dependency audit` di CI, bukan oleh test.

### 19. Cadangan dibaca, diubah, atau tidak bisa dipakai

**Tingkat:** tinggi

**Mitigasi:**

- File cadangan dienkripsi dengan AES-256-GCM, dan kuncinya terpisah dari kunci jurnal. Jurnal di dalamnya tetap terenkripsi dengan kuncinya sendiri.
- File yang diubah, terpotong, atau dibuka dengan kunci lain ditolak sebelum satu baris pun sampai ke database.
- Pemulihan hanya ke database kosong, membandingkan setiap baris, dan dibatalkan seluruhnya kalau ada yang berbeda.
- Pemulihannya dilatih di setiap `pnpm check`. Lihat [cadangan](backup.md).

**Test:**

- `packages/db/src/backup/backup.integration.test.ts`: "cannot be read without its key, and is only for the one who made it", "is refused when it was damaged, cut off, or made with another key, before the database is touched", "comes back as it was: every row, and every rule about the rows", "never overwrites a database that is in use"
- `apps/api/src/testing/restore/restore.concurrency.test.ts`: "costs nothing that was in the backup: the same totals, the same decisions, and the same login"

## Kebijakan keamanan di halaman web

Aturannya ditulis di `apps/web/lib/content-security-policy.ts`:

- **Skrip:** hanya berkas milik Iuno, dan skrip di dalam halaman yang disebut oleh halaman itu. Kode dari teks (`eval`)
  ditolak, jadi Zod dijalankan tanpa itu (`lib/zod-without-eval.ts`).
- **Data:** hanya ke Iuno sendiri, ditambah Sentry kalau `SENTRY_DSN` diisi saat build.
- **Bingkai:** tidak ada situs yang boleh memuat Iuno di dalam bingkai.

Cara menyebut skripnya berbeda menurut jenis halaman:

| Halaman | Cara | Tempat |
|---|---|---|
| Ditulis saat build, isinya sama untuk semua orang | Hash setiap skrip, di `<meta>` di dalam HTML. Tetap berlaku saat service worker memberikannya tanpa koneksi | `scripts/secure-pages.mjs`, bagian dari `pnpm build` |
| Dibuat saat diminta: login dan halaman dengan ID | Nonce baru setiap kali, di header | `proxy.ts` |

Halaman baru dengan ID di alamatnya, atau halaman statis di sebelahnya, harus tercatat di
`lib/content-security-policy.ts`. Kalau tidak, build gagal. `next dev` tidak memakai aturan skrip, jadi periksa hasil build.

Header lain di `next.config.ts` berlaku untuk semua jawaban selain `/api/`, yang memakai header dari API sendiri: HSTS dua
tahun termasuk subdomain, `Permissions-Policy` yang menutup kamera, lokasi, dan lainnya, `nosniff`, `Referrer-Policy`,
serta isolasi dari situs lain. HSTS termasuk subdomain berarti semua subdomain dari alamat Iuno harus memakai HTTPS.

Diperiksa pada 27 Desember 2026 di Chromium: 55 kunjungan ke semua alamat, 96 kunjungan dengan service worker (separuhnya
tanpa koneksi), 30 dialog dan menu, serta proses login. Tidak ada yang ditolak browser, dan skrip yang sengaja disisipkan
tidak pernah berjalan. Firefox dan Safari belum diperiksa.

## Risiko yang tersisa

| Risiko | Tingkat | Kenapa diterima, atau apa yang harus dilakukan |
|---|---|---|
| Orang yang tahu email pemilik bisa mendaftar lebih dulu, karena kepemilikan email tidak diperiksa | Sedang | Buat akunmu sebelum API dibuka ke internet. Sesudahnya pendaftaran tertutup |
| `TRUST_PROXY` yang salah membuat batas percobaan masuk bisa diakali dengan alamat palsu | Rendah | Di Vercel, API menolak menyala dengan nilai lain, dan [uji asap](deployment.md#uji-asap) mencobanya setelah setiap rilis. Di hosting lain, periksa sendiri |
| `sslmode=require` mengenkripsi tetapi tidak memeriksa identitas server | Sedang | Pakai `verify-full` di produksi |
| Gaya sisipan (`style`) masih diizinkan di halaman web, jadi isi yang berhasil masuk bisa mengubah tampilan walaupun tidak bisa menjalankan skrip | Rendah | React dan komponen dialog menulis gaya di dalam halaman |
| Penyerang yang bisa menjalankan SQL sendiri sebagai role API bisa mengaku sebagai pengguna mana pun. RLS melindungi dari query yang lupa menyebut pengguna, bukan dari ini | Sedang | Tidak ada jalan yang diketahui untuk menjalankan SQL sendiri. Untuk satu pemilik, dampaknya sama dengan menguasai API |
| Orang yang bisa memakai profil browser yang masih masuk bisa membuka semuanya | Sedang | Kunci perangkatmu |
| Penyedia AI menyimpan yang terkirim menurut kebijakannya | Rendah | Bisa dimatikan. Lihat [penyedia AI](ai-providers.md) |
| API yang dikuasai bisa menambah jejak audit palsu, walaupun tidak bisa mengubah yang ada | Rendah | Tanda tangan jejak audit tidak sebanding dengan kegunaannya sekarang |
| Cadangan database memuat data yang sudah dihapus sampai cadangannya dihapus | Rendah | `pnpm db:backup` menghapus cadangan yang lebih lama dari 30 hari. Salinan di tempat lain [dihapus sendiri](runbooks/account-deletion.md#cadangan-yang-masih-memuat-akunnya) |
| `esbuild` lama ikut terpasang lewat `drizzle-kit` (kerentanan sedang) | Rendah | Hanya memengaruhi server pengembangan esbuild, yang tidak dipakai Iuno |
