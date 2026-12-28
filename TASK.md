# TASK — Iuno Investment Assistant

Daftar pekerjaan untuk menyelesaikan MVP Iuno, disusun dari [PRD v1.0](docs/Iuno_Investment_Assistant_PRD_v1.0.md) dan kondisi kode per 22 Desember 2026. `BE` = backend, `FE` = frontend.

## Cara pakai

Ketik **`Kerjakan BE01 di TASK.md`**, atau salin prompt lengkap dari task tersebut. Kerjakan sesuai urutan di [Daftar task](#daftar-task), dari atas ke bawah. Satu sesi baru untuk satu task memberi hasil paling rapi.

Kamu tidak perlu memeriksa hasilnya. Agen wajib menguji pekerjaannya sendiri dan hanya bertanya bila butuh sesuatu yang cuma bisa kamu berikan.

| Tanda | Arti |
|---|---|
| `[ ]` | Belum dikerjakan |
| `[~]` | Sebagian selesai; kekurangannya tertulis di Catatan pengerjaan |
| `[x]` | Selesai dan sudah diuji |

## Aturan Kerja

Berlaku untuk setiap task. Agen membaca bagian ini sebelum mulai.

1. **Baca dulu.** Baca task, bagian PRD yang dirujuk, dan kode terkait. Untuk web, baca juga `apps/web/AGENTS.md`. Kode yang ada sekarang lebih dipercaya daripada uraian di dokumen ini.
2. **Periksa dependensi.** Bila task pada kolom "Butuh" belum `[x]`, sebutkan task mana yang harus dikerjakan lebih dulu, lalu berhenti. Dependensi `[~]` boleh dilanjutkan bila kekurangannya tidak memengaruhi task ini. Task Should yang sengaja ditunda tidak menghalangi; lewati bagian yang bergantung padanya dan catat.
3. **Kerjakan sampai tuntas.** Jangan berhenti di rencana atau meminta review. Untuk pilihan teknis, ambil keputusan yang paling sederhana dan catat. Pakai [Keputusan bawaan](#keputusan-bawaan) untuk pertanyaan produk.
4. **Jaga lingkup.** Kerjakan hanya yang diminta task. Temuan lain ditulis di Catatan pengerjaan.
5. **Kontrak dulu.** Perubahan API dimulai dari skema Zod di `packages/contracts`, termasuk OpenAPI. Web harus tetap berfungsi setelah setiap task.
6. **Angka uang tidak pernah memakai floating point.** Gunakan `bigint` atau string desimal. Waktu disimpan UTC dan ditampilkan Asia/Jakarta.
7. **Data yang tidak ada ditampilkan sebagai tidak ada.** Jangan menebak, mengisi 0, atau menampilkan data contoh sebagai data nyata.
8. **Tidak ada transaksi otomatis.** Iuno hanya membantu mengambil keputusan.
9. **UI lengkap** berarti punya kondisi memuat, kosong, gagal, dan berhasil; dapat dipakai dengan keyboard; dan rapi di 360 px serta 1440 px. Teks antarmuka memakai Bahasa Indonesia. Tampilannya mengikuti `docs/design.md`.
10. **Rahasia tetap rahasia.** Jangan menampilkan, mencatat, atau meng-commit isi `.env`. Variabel baru ditambahkan ke `.env.example` dan divalidasi di `packages/config`.
11. **Migration.** Uji di database lokal dulu (tersedia setelah BE02), lalu `pnpm db:check`. Migration yang hanya menambah boleh diterapkan ke Supabase dengan `pnpm db:migrate`. Migration yang menghapus atau mengubah data yang ada harus meminta persetujuan. Tabel baru wajib mengaktifkan RLS dan mencabut akses `anon` serta `authenticated`.
12. **Uji sendiri.** Tulis test untuk perilaku baru, jalankan `pnpm check`, dan buktikan setiap butir "Selesai jika". Perubahan UI dibuka di browser. Test yang gagal diperbaiki, bukan dilewati atau dihapus.
13. **Kredensial belum ada?** Selesaikan dengan implementasi palsu untuk test, tandai `[~]`, dan sebutkan kredensial yang kurang.
14. **Tutup task.** Ubah statusnya di Daftar task, tambah satu baris di Catatan pengerjaan, centang butir terkait di `docs/Checklist-Done.md`, lalu buat satu commit lokal. Pesannya mengikuti Conventional Commits dengan scope area kode, tanpa ID task di subjek maupun isi, misalnya `feat(web): add financial baseline form`; jelaskan alasannya di isi bila perlu. Jangan push atau deploy kecuali diminta.
15. **Laporkan singkat.** Tulis apa yang berubah bagi pengguna, hasil uji, apa yang belum diuji, dan task berikutnya.

## Keputusan bawaan

PRD bagian 27 masih punya pertanyaan terbuka. Agar pekerjaan tidak tertahan, nilai berikut dipakai sampai kamu mengubahnya. Ubah langsung di tabel ini.

| Topik | Keputusan bawaan |
|---|---|
| Jumlah pengguna | Satu akun, milikmu. Semua data tetap terikat ke user agar bisa diperluas. |
| Login | Better Auth: email + password dan passkey. Google opsional. |
| Format CSV | Template Iuno dengan pemetaan kolom. Format khusus aplikasi investasimu dibuat setelah ada contoh berkas. |
| Cakupan obligasi | Rekomendasi hanya SBN ritel dan reksa dana obligasi. Obligasi lain dapat dicatat, tetapi tidak direkomendasikan. |
| Kecepatan data | Saham BEI: EODHD paket gratis (BE50), tertunda 15–20 menit dan dibatasi 20 panggilan per hari. Reksa dana dan obligasi: NAB/harga penutupan yang diisi manual atau CSV. Manual/CSV juga menjadi cadangan untuk saham. |
| Dana darurat | Target 3 × pengeluaran bulanan. Di bawah 1 bulan: rekomendasi beli diblokir. Antara 1 dan 3 bulan: hanya pasar uang. |
| Provider AI | OpenAI lebih dulu (BE31–BE34), lalu Anthropic, Google Gemini, dan API kompatibel-OpenAI (BE49). Ini memperluas PRD, yang hanya menyebut OpenAI. API key disimpan di `.env` server, bukan diisi lewat halaman web. |
| Budget AI | Rp75.000 per bulan untuk gabungan semua provider, berhenti otomatis saat habis. Data pasar berbayar: Rp0. |
| Jurnal dan AI | Tidak dikirim ke AI kecuali kamu mengizinkan per entri dan per analisis. |
| Komponen UI | shadcn/ui dengan tema Iuno. CSS Modules yang ada dipertahankan. |

## Yang perlu kamu siapkan

Hanya ini yang tidak dapat dikerjakan agen. Isi di `.env`, jangan kirim lewat chat.

| Kebutuhan | Dibutuhkan saat | Wajib? |
|---|---|---|
| `DATABASE_URL` dan `DATABASE_MIGRATION_URL` Supabase yang aktif | BE03 | Ya |
| `IUNO_OWNER_EMAIL`, email untuk masuk | BE07 | Ya |
| Data produk yang kamu miliki: minimum pembelian, biaya, dan NAB/harga terbaru | FE16 | Ya, agar rekomendasi berguna |
| Akun Upstash (QStash dan Redis) | BE19 | Saat rilis; lokal tidak butuh |
| `OPENAI_API_KEY` | BE33 | Ya, untuk penjelasan AI, atau key provider lain di bawah. Tanpa key, sistem memakai penjelasan template. |
| API key provider AI lain: `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` (dari proyek dengan penagihan aktif), atau `AI_COMPATIBLE_*` | BE49 | Tidak; isi hanya yang ingin kamu pakai. Caranya di `docs/ai-providers.md` |
| `EODHD_API_KEY` dari akun gratis [EODHD](https://eodhd.com/register) | BE50 | Tidak, tetapi tanpa ini harga saham harus diisi manual atau CSV |
| Akun dan kunci [WebAPI BPS](https://webapi.bps.go.id/) untuk inflasi otomatis | Kapan saja setelah BE20 | Tidak; tanpa ini inflasi diisi manual atau lewat CSV |
| Kredensial Google OAuth | BE07 | Tidak |
| DSN Sentry | BE43 | Tidak |
| Akun Vercel dan persetujuan deploy | BE47 | Ya, untuk rilis |

Sebelum Iuno dipakai orang lain, kamu juga perlu kajian hukum tentang izin Penasihat Investasi dan lisensi data pasar (PRD bagian 5 dan 19).

## Kondisi awal

`pnpm check` lulus, tetapi hal berikut memengaruhi urutan pekerjaan:

- **Perhitungan unit pecahan salah.** Membeli 1,5 unit terbaca 51 unit, dan transaksi baru dilaporkan gagal walau tersimpan. Diperbaiki di BE01; dugaan transaksi ganda masih perlu diperiksa.
- **NAB lebih dari 2 desimal ditolak.** Diperbaiki di BE03; migration `0002_unit_price_precision` harus diterapkan ke Supabase sebelum mencatat NAB berdesimal panjang, karena kolom lama membulatkannya ke 2 desimal.
- **API awalnya tidak memakai login.** Sejak BE08 semua data hanya bisa dibuka setelah masuk.
- **Halaman awalnya berisi contoh.** Sejak FE37 semua halaman memakai data nyata.

## Daftar task

93 task: 50 backend dan 43 frontend. **Must** wajib untuk MVP; **Should** boleh ditunda.

### Fase 1 — Fondasi

| Status | ID | Task | Prioritas | Butuh |
|---|---|---|---|---|
| `[~]` | [BE01](#be01) | Perbaiki bug desimal pada ledger | Must | — |
| `[x]` | [BE02](#be02) | Integration test memakai database PostgreSQL lokal | Must | BE01 |
| `[~]` | [BE03](#be03) | Dukung presisi NAB dan pembulatan unit reksa dana | Must | BE02 |
| `[x]` | [BE04](#be04) | Transaksi database atomik dengan konteks audit | Must | BE02 |
| `[~]` | [BE05](#be05) | Idempotency-Key dan kontrol versi untuk semua mutasi | Must | BE04 |
| `[x]` | [BE06](#be06) | CI GitHub Actions | Must | BE02 |
| `[x]` | [FE01](#fe01) | Design token dan komponen dasar | Must | — |
| `[x]` | [FE02](#fe02) | Fondasi test frontend dan mock API | Must | FE01 |
| `[x]` | [FE03](#fe03) | Komponen tampilan data dan state halaman | Must | FE01, FE02 |
| `[x]` | [FE04](#fe04) | Lapisan data dengan TanStack Query | Must | FE02, FE03, BE05 |
| `[~]` | [BE07](#be07) | Autentikasi satu pengguna dengan Better Auth | Must | BE04 |
| `[x]` | [BE08](#be08) | Otorisasi, CSRF, dan rate limit untuk seluruh API | Must | BE07 |
| `[x]` | [FE05](#fe05) | Halaman masuk dan perlindungan route | Must | FE04, BE08 |
| `[x]` | [FE06](#fe06) | App shell dengan data nyata | Must | FE05 |

### Fase 2 — Profil dan inti portofolio

| Status | ID | Task | Prioritas | Butuh |
|---|---|---|---|---|
| `[~]` | [BE09](#be09) | API baseline finansial berversi | Must | BE08 |
| `[~]` | [BE10](#be10) | API profil risiko | Must | BE08 |
| `[~]` | [BE11](#be11) | API tujuan finansial | Must | BE08 |
| `[~]` | [BE12](#be12) | Persetujuan, preferensi, dan status onboarding | Must | BE09, BE10, BE11 |
| `[x]` | [FE07](#fe07) | Onboarding: alur, persetujuan, dan lanjutkan proses | Must | FE05, BE12 |
| `[x]` | [FE08](#fe08) | Onboarding: baseline finansial | Must | FE07, BE09 |
| `[x]` | [FE09](#fe09) | Onboarding: kuesioner profil risiko | Must | FE07, BE10 |
| `[x]` | [FE10](#fe10) | Onboarding: tujuan, portofolio awal, dan konfirmasi | Must | FE08, FE09, BE11 |
| `[x]` | [FE11](#fe11) | Halaman Tujuan | Must | FE10 |
| `[x]` | [BE13](#be13) | Ledger berhalaman dan ringkasan lengkap | Must | BE08 |
| `[x]` | [FE12](#fe12) | Portofolio: kepemilikan dan ringkasan | Must | FE06, BE13 |
| `[x]` | [FE13](#fe13) | Portofolio: riwayat dan form transaksi | Must | FE12 |
| `[~]` | [BE14](#be14) | Impor CSV: pratinjau | Must | BE13 |
| `[~]` | [BE15](#be15) | Impor CSV: simpan dan batalkan | Must | BE14 |
| `[x]` | [FE14](#fe14) | Impor CSV di web | Must | FE13, BE15 |

### Fase 3 — Data pasar dan mesin kuantitatif

| Status | ID | Task | Prioritas | Butuh |
|---|---|---|---|---|
| `[~]` | [BE16](#be16) | API katalog instrumen | Must | BE08, BE03 |
| `[~]` | [BE17](#be17) | Package data-adapters dan pencatatan harga | Must | BE16 |
| `[x]` | [FE15](#fe15) | Jelajahi: katalog instrumen | Must | FE06, BE17 |
| `[x]` | [FE16](#fe16) | Detail instrumen dan input harga | Must | FE15 |
| `[~]` | [BE18](#be18) | Aksi korporasi | Must | BE17 |
| `[x]` | [FE43](#fe43) | Catat stock split dan jatuh tempo | Must | FE16, BE18 |
| `[~]` | [BE19](#be19) | Infrastruktur job | Must | BE08 |
| `[~]` | [BE20](#be20) | Penjadwalan refresh dan sumber resmi | Must | BE19, BE17 |
| `[~]` | [BE50](#be50) | Harga saham BEI otomatis dari EODHD | Must | BE20 |
| `[~]` | [BE21](#be21) | Snapshot portofolio dan deret waktu kinerja | Must | BE18, BE19 |
| `[x]` | [FE17](#fe17) | Grafik kinerja dan pergeseran alokasi | Must | FE12, BE21 |
| `[~]` | [BE22](#be22) | API watchlist dan alert | Must | BE19, BE17 |
| `[x]` | [FE18](#fe18) | Watchlist | Must | FE16, BE22 |
| `[~]` | [BE23](#be23) | Metrik per kelas aset dan fakta terhitung | Must | BE18, BE20, BE21 |
| `[x]` | [FE19](#fe19) | Bandingkan instrumen | Must | FE16, BE23 |
| `[~]` | [BE24](#be24) | Mesin kelayakan kandidat | Must | BE12, BE23 |
| `[~]` | [BE25](#be25) | Skor berversi | Must | BE24 |
| `[x]` | [BE26](#be26) | Pengalokasi nominal | Must | BE25 |
| `[x]` | [BE27](#be27) | Analisis skenario | Should | BE26, BE21 |

### Fase 4 — Rekomendasi, AI, dan jurnal

| Status | ID | Task | Prioritas | Butuh |
|---|---|---|---|---|
| `[~]` | [BE28](#be28) | Pipeline rekomendasi tanpa AI | Must | BE26, BE19 |
| `[~]` | [BE29](#be29) | Progres dan pembatalan job rekomendasi | Must | BE28 |
| `[x]` | [FE20](#fe20) | Form permintaan rekomendasi | Must | FE11, FE15, BE28 |
| `[x]` | [FE21](#fe21) | Layar progres rekomendasi | Must | FE20, BE29 |
| `[~]` | [FE22](#fe22) | Detail dan riwayat rekomendasi | Must | FE21 |
| `[~]` | [BE30](#be30) | API keputusan dan jurnal | Must | BE28 |
| `[x]` | [FE23](#fe23) | Mencatat keputusan | Must | FE22, BE30 |
| `[x]` | [FE24](#fe24) | Jurnal investasi | Must | FE23 |
| `[x]` | [FE25](#fe25) | Dashboard sepenuhnya dari data nyata | Must | FE17, FE22, BE22 |
| `[x]` | [BE31](#be31) | Package AI: skema, prompt, dan client netral provider | Must | BE28 |
| `[x]` | [BE32](#be32) | Validator keluaran AI | Must | BE31 |
| `[~]` | [BE33](#be33) | Hubungkan AI ke pipeline rekomendasi | Must | BE32, BE29, BE12 |
| `[~]` | [BE34](#be34) | Evaluasi AI dan gerbang rilis | Must | BE33 |
| `[~]` | [BE49](#be49) | Dukungan API key dari provider AI lain | Must | BE34 |
| `[~]` | [BE35](#be35) | API Assistant | Must | BE33 |
| `[x]` | [FE26](#fe26) | Halaman Assistant | Must | FE22, BE35 |
| `[x]` | [FE27](#fe27) | Simulasi skenario | Should | FE17, BE27 |
| `[~]` | [BE36](#be36) | Deteksi sinyal perilaku | Should | BE30, BE21 |
| `[~]` | [BE37](#be37) | Tinjauan hasil keputusan | Should | BE30, BE21, BE19 |
| `[x]` | [FE28](#fe28) | Pola perilaku dan tinjauan keputusan | Should | FE24, BE36, BE37 |

### Fase 5 — Offline, privasi, dan pengerasan

| Status | ID | Task | Prioritas | Butuh |
|---|---|---|---|---|
| `[~]` | [BE38](#be38) | API sinkronisasi offline | Must | BE30, BE05 |
| `[x]` | [FE29](#fe29) | PWA dapat dipasang | Must | FE06 |
| `[x]` | [FE30](#fe30) | Service worker dan pembaruan aplikasi | Must | FE29, FE25 |
| `[x]` | [FE31](#fe31) | Baca data saat offline | Must | FE30 |
| `[x]` | [FE32](#fe32) | Catat transaksi dan jurnal saat offline | Must | FE31, BE38 |
| `[x]` | [FE33](#fe33) | Penyelesaian konflik | Must | FE32 |
| `[x]` | [BE39](#be39) | Web Push | Should | BE22, BE12 |
| `[x]` | [FE34](#fe34) | Notifikasi dan preferensinya | Should | FE30, BE39 |
| `[x]` | [BE40](#be40) | Ekspor data | Must | BE30, BE19 |
| `[x]` | [BE41](#be41) | Hapus akun dan retensi data | Must | BE40 |
| `[x]` | [FE35](#fe35) | Pengaturan: profil, batas investasi, AI, dan keamanan | Must | FE09, FE26, BE12, BE49 |
| `[x]` | [FE36](#fe36) | Pengaturan: privasi, ekspor, dan hapus akun | Must | FE35, BE41 |
| `[x]` | [BE42](#be42) | API kesehatan sistem | Should | BE20, BE33, BE38 |
| `[x]` | [FE37](#fe37) | Halaman Kesehatan sistem | Should | FE06, BE42 |
| `[x]` | [FE38](#fe38) | Glosarium dan penjelasan istilah | Should | FE22, FE31 |
| `[x]` | [BE43](#be43) | Observability dan analitik produk | Must | BE33 |
| `[x]` | [BE44](#be44) | Pengerasan keamanan | Must | BE41, BE35, BE39 |

### Fase 6 — Verifikasi dan rilis

| Status | ID | Task | Prioritas | Butuh |
|---|---|---|---|---|
| `[x]` | [FE39](#fe39) | Audit aksesibilitas | Must | FE28, FE33, FE34, FE36, FE37, FE38, FE27, FE19, FE18, FE14 |
| `[x]` | [FE40](#fe40) | Performa dan keamanan browser | Must | FE39 |
| `[x]` | [BE45](#be45) | Backtest dan kalibrasi kebijakan | Should | BE34, BE20 |
| `[x]` | [BE46](#be46) | Performa dan ketahanan API | Must | BE42, BE43, BE44 |
| `[x]` | [FE41](#fe41) | Uji end-to-end | Must | FE40 |
| `[x]` | [BE47](#be47) | Siapkan deployment | Must | BE46, BE06, FE05 |
| `[x]` | [BE48](#be48) | Backup, pemulihan, dan runbook | Must | BE47 |
| `[x]` | [FE42](#fe42) | Verifikasi akhir MVP | Must | FE41, BE48, BE45 |

### Fase 7 — Dari komputer uji ke pemakaian sungguhan

Kekurangan yang ditemukan [verifikasi MVP](docs/mvp-verification.md) dan tidak bisa ditutup tanpa akun, kunci, atau perangkat darimu.

| Status | ID | Task | Prioritas | Butuh |
|---|---|---|---|---|
| `[ ]` | [BE51](#be51) | Jalankan di Supabase dan Vercel | Must | FE42 |
| `[ ]` | [BE52](#be52) | Nilai model AI sungguhan | Must | FE42 |
| `[ ]` | [FE44](#fe44) | Uji di ponsel, Safari, dan pembaca layar sungguhan | Must | BE51 |
| `[ ]` | [BE53](#be53) | Ukur pemakaian sungguhan | Should | BE51 |

## Catatan pengerjaan

Satu baris per task. Yang terbaru di atas.

| Tanggal | ID | Hasil | Belum selesai atau temuan |
|---|---|---|---|
| 2026-12-27 | FE42 | Setiap FR, user story, dan Definition of Done punya status dan bukti di `docs/mvp-verification.md`; test menolak persyaratan yang tidak ada di sana, dan bukti yang tidak ada lagi. 34 dari 39 terbukti, termasuk semua Must kecuali FR-014. Pengguna baru dicoba dari daftar sampai keputusan pertama di ponsel dan desktop, setiap tautan diikuti, dan setiap tombol ditekan. Yang diperbaiki: katalog kosong baru diberitahukan setelah analisis; pembelian terkecil dan waktu harga tidak tampil per kandidat (US-01); umur harga tidak tampil di kartu riwayat dan Ringkasan; "Ubah data" di Assistant tidak menunjukkan apa-apa di layar lebar; dan test halaman menerima 404. Alur pengguna baru dan tautan mati sekarang diperiksa e2e. README web ditulis ulang | Sebagian: FR-014, US-02, dan DoD-4 menunggu model AI sungguhan (BE52); FR-024 dan DoD-6 menunggu ponsel dan pembaca layar sungguhan (FE44). Belum pernah berjalan di produksi (BE51), jadi sesi tanpa crash dan kecepatan sebenarnya belum terukur (BE53). Teks hukum serta batas risiko belum ditinjau ahli. Asumsi rekomendasi tampil, tetapi tidak bisa dikonfirmasi langsung di sana |
| 2026-12-27 | BE48 | `pnpm db:backup` menyimpan seluruh database pada satu saat ke satu file terenkripsi (AES-256-GCM), dan menghapus cadangan yang lebih lama dari 30 hari. `pnpm db:restore` hanya mau mengisi database kosong, membandingkan setiap baris, dan membatalkan semuanya kalau ada yang berbeda. `pnpm db:rehearse-restore` melatihnya di PostgreSQL sementara, dengan akun contoh atau file sungguhan. Hasil dengan 379.420 baris: jumlah dan isi ke-56 tabel, total portofolio, 12 rekomendasi yang dihitung ulang, 150 jurnal, dan 24 jawaban API sama persis. Cadangan sekitar 3 detik, pemulihan sekitar 12 detik. Versi kecilnya berjalan di setiap `pnpm check`. Tujuh runbook ada di `docs/runbooks/`; SQL, tautan, dan nama perintahnya diperiksa test, dan perintah `pnpm`-nya dicoba dari awal sampai akhir pada database lokal, termasuk memulihkan lalu masuk dengan password lama. Latihan itu menemukan bug di driver `postgres`: membaca tabel besar bisa berhenti selamanya. Sudah diakali, dengan test | **Paket Supabase tidak diketahui**, karena perlu dilihat di dashboard; kemampuan tiap paket ada di `docs/backup.md`. Paket Free tidak punya cadangan otomatis, jadi sampai `pnpm db:backup` dijadwalkan, data produksi mungkin tidak punya cadangan sama sekali. Belum dicoba: memulihkan ke Supabase sungguhan, jadwal harian di Windows dan cron, dan perintah `vercel` (hanya dicocokkan dengan bantuan CLI). RPO 24 jam dan RTO 2 jam adalah sasaran; pekerjaan tangan di Supabase dan Vercel belum diukur |
| 2026-12-27 | BE47 | Web dan API siap untuk dua project Vercel di Singapura: `vercel.json` masing-masing, titik masuk API yang terpisah dari `listen`, dan batas job 280 detik di bawah batas fungsi 300 detik. API menolak menyala di Vercel kalau ada pengaturan yang tidak aman, termasuk preview yang memakai database produksi. Web memberi tahu API alamat pengunjung dengan rahasia bersama, karena Vercel menyembunyikannya; tanpa itu orang asing bisa menghabiskan jatah percobaan masuk. Alur rilis (`release.yml`) hanya bisa dijalankan dengan tangan: migration, API, web, lalu `pnpm smoke`. `pnpm release:rehearse` menjalankan kedua build dengan HTTPS, PostgreSQL, dan tiruan QStash serta Redis; uji asap, login, job, dan progres lulus terhadap hasil `vercel build` sungguhan, dan gagal saat sengaja dirusak. Variabel, langkah, dan rollback ada di `docs/deployment.md` | **Belum ada yang dirilis atau diubah di layanan luar; menunggu persetujuanmu.** Dibutuhkan: akun dan token Vercel, dua project, Supabase untuk preview, Upstash Redis dan QStash, serta secret di GitHub. Region, batas waktu, pengaliran di Vercel, dan alur rilisnya sendiri baru bisa dibuktikan saat itu. Setelah rollback di Vercel, rilis berikutnya tidak otomatis tayang; uji asap memeriksa versinya. Satu uji end-to-end kadang gagal karena pindah halaman sebelum penyimpanan selesai, dan sudah diperbaiki |
| 2026-12-27 | FE41 | `pnpm e2e` membuka Iuno di layar desktop, Pixel 7 (Chromium), dan iPhone 15 (WebKit), dengan web hasil build, API, dan PostgreSQL sungguhan; hanya model AI yang palsu. Yang diuji: daftar sampai tinjauan keputusan, catat tanpa koneksi lalu tutup, buka, dan terkirim sekali, konflik dengan perangkat lain, AI mati, harga usang, budget AI habis, sesi habis saat menyimpan, ekspor, hapus akun, dan setiap halaman dibuka dari alamatnya. Seluruhnya 30 test, lulus tiga kali berturut-turut tanpa percobaan ulang. Lima bug di Iuno ditemukan dan diperbaiki, masing-masing dengan test: daftar transaksi yang dibaca tanpa koneksi tidak pernah diperbarui setelah tersambung; perubahan yang disimpan tepat setelah halaman dibuka bisa ditolak saat tanpa koneksi; daftar tidak menampilkan versi server setelah konflik; formulir kosong terbuka lagi setelah sesi habis, padahal isinya sudah tersimpan; dan halaman Hapus akun kadang tidak cocok dengan HTML dari server. Formulir yang bisa disimpan tanpa koneksi sekarang juga mengatakannya. CI menjalankan suite ini di job sendiri dan menyimpan laporan, trace, dan screenshot saat gagal. Cara kerjanya ada di `docs/e2e.md`. | Job CI-nya berjalan pertama kali di GitHub pada 28 Desember 2026 dan lulus. WebKit di Linux bukan Safari, dan ponsel sungguhan belum dicoba; begitu juga login Google, passkey, dan notifikasi sistem. `actions/upload-artifact` memakai v4.6.2, bukan versi terbaru, karena hanya commit versi itu yang bisa dipastikan dari sini; Dependabot akan mengusulkan yang baru. |
| 2026-12-27 | BE46 | Dengan 5.000 transaksi dan 261.000 harga, 29 dari 138 jenis permintaan dulu melewati p95 800 ms; daftar instrumen, pantauan, dan pencatatan harga butuh 17–35 detik. Sekarang tidak ada, dan yang paling lama 616 ms. Penyebab utamanya: harga terakhir dicari dengan membaca seluruh riwayat untuk setiap instrumen, setiap perubahan memeriksa seluruh ledger, dan beberapa hal ditanyakan satu per satu. Tabel sebelum dan sesudah ada di `docs/api-performance.md`. `pnpm perf:api` mengulang pengukurannya, dan `pnpm test` gagal kalau sebuah rute bertanya lebih sering ke database saat datanya bertambah, atau kalau rute baru belum punya skenario. API memakai empat koneksi database, jadi permintaan Ringkasan selesai dalam 476 ms, dari 955 ms. Database yang lambat atau diam kini dijawab 503 setelah 10–12 detik (dulu ditunggu tanpa batas), dan web menampilkan salinan terakhir beserta umurnya. Sumber harga mati menampilkan harga lama sebagai `stale`, dan AI mati membuat Iuno menulis penjelasannya sendiri; semuanya diuji dengan PostgreSQL sungguhan. | Diukur di mesin uji dengan jeda 2 ms ke database, belum di produksi. API harus satu region dengan database: dengan jeda 20 ms, permintaan Ringkasan butuh 2,3 detik. Antrean offline dikirim 10 perubahan sekali kirim (dulu 50), supaya setiap kiriman tetap di bawah 800 ms. Pola perilaku dicari paling lambat 11 detik setelah perubahan terakhir, bukan seketika. Pengukuran kode lama hanya 5 putaran, dan beberapa hanya 1–2 karena pekerjaan di belakang layarnya terlalu lama. Tidak ada migration baru. |
| 2026-12-27 | BE45 | Paket baru `packages/backtest` menjalankan pipeline rekomendasi yang sama, bulan demi bulan, dengan data masa lalu. Setiap baris data membawa saat ia diketahui; baris dari masa depan menghentikan backtest dengan `LookAheadError`. Test menyuntikkannya untuk harga, koreksi, fakta, tanggal pemeriksaan, stock split, dan pembayaran, dan semuanya ditolak. Produk yang tutup, disuspensi, atau bangkrut ikut dihitung. Laporannya membandingkan kebijakan dengan menabung di pasar uang dan alokasi tetap lewat delapan ukuran, menguji kepekaan tiap bobot, lalu memilih bobot di periode awal dan mengujinya di 12 bulan berikutnya. `pnpm backtest` memakai empat pasar buatan (hasilnya di `docs/backtest-report.md`), dan `pnpm backtest:recorded` memakai harga di database. Usulan bobot hanya tersimpan sebagai versi nonaktif; `pnpm policy` menampilkan dan mengaktifkannya. Aturannya ada di `docs/backtest.md`. | Belum ada usulan bobot baru, karena baru diuji di pasar buatan. Di sana kebijakan tidak pernah melanggar profil atau batas, tetapi memilih produk yang lebih mahal daripada alokasi tetap; bobot biaya paling layak diuji lebih dulu. Harga tercatat belum bisa menguji bobot: katalog hanya menyimpan biaya dan risiko yang terbaru, dan memeriksa ulang produk memendekkan masa yang bisa diuji. Perlu tabel riwayat fakta instrumen; belum ada task-nya. |
| 2026-12-27 | FE40 | LCP Ringkasan pada kunjungan pertama di simulasi 4G dan ponsel menengah: p75 dari 3.020 menjadi 2.400 ms, median dari 2.644 menjadi 2.200 ms; kunjungan berikutnya p75 1.220 ms. JavaScript untuk membukanya turun dari 383 menjadi 318 KB, dan build gagal kalau sebuah halaman melewati batasnya. Pergeseran tata letak turun dari 0,059 menjadi 0,004, dan tidak ada yang bergeser 0,01 atau lebih di 41 alamat pada dua lebar layar (sebelumnya 14). CSP: halaman statis menyebut skripnya dengan hash di dalam HTML, halaman lain dengan nonce; ditambah HSTS, Permissions-Policy, dan frame-ancestors. Tidak ada pelanggaran di semua alamat, termasuk dengan service worker dan tanpa koneksi, dan skrip yang sengaja disisipkan ditolak. Profil uji dan aturannya ada di `docs/web-performance.md`, kebijakannya di `docs/threat-model.md`. | Batas 2,5 detik tercapai dengan jarak tipis: hasilnya naik turun sekitar 10%, dan satu putaran saat mesin sibuk mencatat p75 2.584 ms. Di 4G lambat kunjungan pertama masih 3,8 detik, dan nilai performa Lighthouse di ponsel sekitar 55. Belum diukur di ponsel sungguhan, dan belum ada pemantauan kecepatan di produksi. CSP baru diperiksa di Chromium. Gaya sisipan masih diizinkan. BE47: pastikan perubahan pada HTML setelah `next build` tetap ada di hosting, dan semua subdomain memakai HTTPS karena HSTS mencakupnya. |
| 2026-12-27 | FE39 | Tidak ada pelanggaran axe serius atau kritis di 37 halaman, terisi, kosong, dan saat API gagal; diperiksa di Chromium pada build produksi, dan `apps/web/app/accessibility.test.tsx` menjaganya (halaman baru yang belum didaftarkan membuat test gagal). Onboarding, transaksi, impor, rekomendasi, keputusan, dan konflik diselesaikan hanya dengan keyboard. Zoom 200% dan 400%, lebar 320 px, huruf 200%, reduced motion, dan forced colors diuji. Yang diperbaiki antara lain tautan yang hanya dibedakan warna, nama tombol yang berbeda dari tulisannya, tulisan sumbu grafik yang terlalu redup, tautan untuk melewati menu, fokus setelah pindah halaman, breakpoint dalam `rem`, dan tabel geser yang tidak terjangkau keyboard. Satu bug di luar aksesibilitas ikut ditemukan: cahaya bulan di halaman depan menutupi tautan di atasnya sehingga tidak bisa diklik di layar lebar. Hasil lengkap di `docs/accessibility-report.md`. | Pembaca layar sungguhan, ponsel sungguhan, Firefox, dan Safari belum diuji; urutan mencobanya ada di laporan. Panel notifikasi yang terbuka menutupi sebagian menu samping, dan itu dibiarkan. |
| 2026-12-27 | BE44 | `docs/threat-model.md` memuat 18 ancaman, 15 di antaranya tinggi; setiap yang tinggi menyebut mitigasi dan test-nya, dan sebuah test gagal kalau test itu hilang. Role `iuno_api` dan `iuno_worker` (migration 0034) hanya punya hak yang dipakai, dengan policy RLS per pengguna untuk API; semua test API sekarang berjalan sebagai role itu. `pnpm db:create-logins` membuat login keduanya, dan langkah peralihan serta kembalinya ada di `docs/database-roles.md`. Tinjauan semua endpoint menemukan dan menutup: endpoint masuk membaca isi sebesar apa pun, sekarang 64 KB; alamat database tanpa enkripsi diterima begitu saja, sekarang ditolak; karakter nol, isi yang bersarang sangat dalam, dan isi yang dimampatkan menjadi galat 500, sekarang 400. Test baru mengunjungi setiap endpoint dengan ID milik orang lain, sekali tanpa RLS, dan dengan masukan berbahaya. Cara mengganti setiap rahasia ada di `docs/secrets.md`. | Database yang sudah dipakai belum dialihkan: jalankan `pnpm db:migrate` lalu `pnpm db:create-logins` kalau kamu setuju. Peralihannya baru dicoba di PostgreSQL 17 biasa, belum di Supabase. Alamat database di `.env` harus memakai `sslmode=require` atau `verify-full`; tanpa itu API menolak menyala. Dengan role baru, setiap query menjadi satu transaksi, jadi lebih banyak bolak-balik ke database; diukur di BE46. CSP halaman web dikerjakan di FE40, pemeriksaan sertifikat database di BE47. |
| 2026-12-27 | BE43 | Satu trace ID mengikuti permintaan dari browser ke API, job, panggilan AI, dan jejak audit, dan tersimpan di `jobs` serta `ai_usage_events`. Log, trace, metrik, dan laporan galat lewat satu paket baru, `packages/telemetry`, yang hanya meloloskan field dan nama yang terdaftar; bunyi pesan galat selalu dibuang, dan kiriman ke Sentry disusun ulang tepat sebelum keluar. Sentry dan OpenTelemetry hanya dimuat bila `SENTRY_DSN` diisi, di API maupun web. Metriknya: lama permintaan, job, dan AI, biaya, token, pengambilan dan umur harga, serta hasil sinkronisasi. Analitik produk ada di database sendiri: empat event tanpa teks atau nominal di `product_events` (400 hari), dan `pnpm analytics:report` mencetak ukuran PRD bagian 23 dengan target bagian 3.2. Halaman di luar menu sekarang juga punya tampilan galat. Pemberitahuan privasi menjadi versi 8, jadi persetujuan diminta lagi. Test: data finansial contoh dikirim lewat setiap alamat API, login, job, AI, sinkronisasi, stream, proses yang mati, dan browser, lalu dicari di log dan di server Sentry tiruan; test-nya gagal kalau penyaringnya dibocorkan. Dicoba di Chromium dengan API, PostgreSQL, dan Sentry tiruan. Aturannya di `docs/observability.md`. | Belum dicoba dengan akun Sentry sungguhan karena DSN-nya belum ada. Source map belum diunggah (BE47). Migration 0033 belum diterapkan ke Supabase. Nama model AI sengaja tidak ada di telemetry. Yang terjadi tanpa koneksi tidak dihitung. |
| 2026-12-27 | FE38 | Daftar 69 istilah dengan arti singkat, contoh Rupiah, dan salah paham umum, sebagai data bertipe di `packages/domain/src/glossary`. Kata bergaris titik-titik di Portofolio, Bandingkan, Rekomendasi, dan Tujuan membuka penjelasannya lewat klik, sentuh, atau keyboard, juga di dalam panel samping. Halaman `/learn` (menu Belajar istilah) menampilkan semuanya per kelompok dengan pencarian, dan bisa dibuka tanpa koneksi. Assistant memakai daftar yang sama, jadi istilahnya bertambah dari 39 menjadi 69; contoh Rupiahnya tidak dikirim ke model. Test: setiap istilah yang dirujuk halaman tersedia, contoh hasil hitungan dihitung ulang dengan rumus Iuno, tidak ada saran produk, halaman utuh di HTML, dan service worker membukanya saat terputus. Dicoba di Chromium pada 360 dan 1440 px, juga dengan koneksi diputus. Aturannya di `docs/glossary.md`. | Isinya belum ditinjau ahli keuangan. Belum dicoba dengan pembaca layar sungguhan (FE39). |
| 2026-12-27 | FE37 | `/system-health` menjawab apakah data dan layanan bisa dipercaya sekarang: satu kesimpulan di atas, daftar yang perlu dilihat dengan dampak dan tindakannya, lalu harga, pekerjaan latar belakang, sinkronisasi (perangkat dan server), dan AI. Harga bisa diminta sekarang, job yang gagal bisa dicoba lagi dengan hasil yang muncul sendiri, dan trace ID bisa disalin. Fitur yang belum diatur di server dipisah dari masalah. Kalau pemeriksaannya sendiri gagal, bagian itu tertulis "Belum bisa dicek", dan keadaan lama diberi tanggal. Test: semua sehat, sebagian terganggu, salah satu atau kedua endpoint gagal, API atau database mati, coba lagi, dan salin. Diperiksa di Chromium terhadap API dan PostgreSQL sungguhan pada 360 dan 1440 px. | `retrying` di API sekarang hanya menghitung yang menunggu percobaan berikutnya, supaya halaman tahu kapan coba lagi selesai. |
| 2026-12-27 | BE42 | `GET /v1/data-health` memberi umur dan kualitas per sumber: hasil tujuh hari, kuota, asal harga yang dipakai, dan indikator. `GET /v1/system-health` memberi antrean, job gagal, konflik, perubahan yang ditolak, budget dan kegagalan AI, serta daftar mode terdegradasi. `POST /v1/data-health/refresh` meminta harga paling sering 15 menit sekali, dan `POST /v1/system-health/jobs/:id/retry` memberi satu percobaan lagi, paling sering satu menit setelah gagal; keduanya menjawab 429 dengan `Retry-After`. Kegagalan hanya berupa kode dan trace ID. Test: sumber usang, provider mati, dead letter, budget AI habis, job milik orang lain, dan jawaban yang bebas dari isi job, jawaban sumber, pesan error, dan SQL. Dicoba juga di server dengan PostgreSQL. Aturannya di `docs/health.md`. | Tidak ada tabel atau migration baru. Rekomendasi, pertanyaan, dan ekspor yang gagal tidak dicoba lagi dari sini, karena pengguna sudah diberi tahu dan memulainya dari halamannya. Pilihan pengguna, seperti mematikan AI, tidak dihitung sebagai gangguan. |
| 2026-12-27 | FE36 | Halaman `/settings/privacy`: setiap persetujuan dengan versi, waktu, dan akibat pencabutannya, bisa dicabut dan diberikan lagi dengan teks yang berlaku; masa simpan dengan peringatan kalau data lama ikut terhapus; dan ekspor dengan verifikasi ulang, progres, dan unduhan. Halaman `/settings/privacy/delete-account` menjelaskan yang hilang dan yang tersisa, menawarkan ekspor, memastikan login-nya baru sebelum ada yang diketik, lalu meminta HAPUS AKUN. Setelah terjadwal, data di perangkat dihapus dan halaman `/account-deletion` menampilkan waktu dan nomor bukti. Selama 7 hari setiap halaman mengingatkan dan bisa membatalkan. Test: verifikasi ulang gagal, juga saat login menjadi terlalu lama ketika halaman terbuka; ekspor kedaluwarsa ketika halaman terbuka; dan pembatalan. Dicoba di Chromium dengan API sungguhan: ZIP terunduh dan utuh, IndexedDB dan cache kosong setelah penjadwalan, tidak ada sesi tersisa, dan datanya utuh setelah dibatalkan. Lebar 360 dan 1440 px rapi. | Pemberitahuan privasi naik ke versi 7, karena versi 6 menyebut ekspor dan hapus akun belum tersedia; pengguna akan diminta menyetujuinya lagi. `GET /v1/account/deletion` kini juga memberi `needsSignIn`. Masuk lagi berarti sesi baru, jadi ekspor yang belum diunduh ikut hilang; halamannya mengatakannya. |
| 2026-12-27 | FE35 | Pengaturan kini punya enam bagian dengan halamannya sendiri. Kondisi keuangan dan profil risiko menampilkan versi berlaku dan riwayat dengan perbandingannya. Batas investasi menjelaskan dampak tiap batas pada portofolio yang sekarang. AI: saklar, model utama dan cadangan, budget, dan pemakaian per penyedia; penyedia baru meminta persetujuan dulu, dan model yang belum bisa dipilih menyebut alasannya. Sumber data menampilkan keadaan sumber harga dan bisa mencatat indikator ekonomi. Keamanan: passkey, password, verifikasi dua langkah dengan kode QR yang dibuat di browser, dan perangkat yang sedang masuk. Tiap bagian disimpan sendiri; isian yang bentrok tidak hilang dan tidak menimpa diam-diam, dan pindah halaman dengan isian yang belum disimpan ditanya dulu, juga lewat tombol Kembali. Dicoba di Chromium dengan API sungguhan: konflik edit, ganti penyedia, passkey, TOTP, perangkat lain yang dikeluarkan, dan sesi yang sedang dipakai. Lebar 360 dan 1440 px rapi. | Pilihan model dicoba dengan key palsu dan tanda lolos evaluasi buatan, karena belum ada API key penyedia. Chrome memanggil listener `popstate` sesuai urutan daftarnya, jadi penjaganya dipasang di `instrumentation-client.ts` sebelum Next.js. Daftar perangkat dan passkey baru butuh login kurang dari 24 jam (aturan Better Auth); halamannya mengantar masuk lagi. Akun yang hanya memakai Google membuat password lewat `pnpm auth:reset-password`. Masa simpan, ekspor, dan hapus akun di FE36. Library baru: `uqr` (MIT, tanpa dependensi). |
| 2026-12-27 | BE41 | `DELETE /v1/account` (login paling lama 10 menit) mengakhiri semua sesi dan menjadwalkan penghapusan 7 hari lagi; `GET/DELETE /v1/account/deletion` melihat dan membatalkannya. Job `delete_due_accounts` memeriksa setiap jam. Penghapusannya lewat fungsi `iuno_purge_account`: trigger hanya membiarkan role pemilik fungsi itu lewat, tidak ada yang bisa menjadi role itu, hanya `iuno_worker` yang bisa memanggilnya, dan fungsi menolak permintaan yang belum lewat masa tenggang. Yang tersisa hanya bukti berisi ID acak dan waktunya. Test mengisi setiap tabel milik pengguna untuk dua akun, menghapus satu, lalu membandingkan seluruh isi database: tidak ada baris maupun ID dan email yang tersisa, dan akun lain sama persis. Tabel baru tanpa baris contoh membuat test itu gagal. Trigger tetap menolak perubahan biasa, juga setelah penghapusan di koneksi yang sama. Pembersihan berkala kini juga menghapus sesi dan kode masuk yang kedaluwarsa, dan satu test memeriksa semua masa simpan dari `user_settings`. Aturan dan jadwalnya di `docs/account-deletion.md`. | Dicoba lewat API dengan PostgreSQL sementara: akun dengan 20.000 transaksi terhapus dalam 0,3 detik. Database test kini berjalan sebagai pemilik database yang bukan superuser, seperti di Supabase, dan semua migration tetap berhasil. Migration 0032 membuat dua role dan belum diterapkan ke Supabase. Belum ada halamannya; itu FE36, yang juga menaikkan versi pemberitahuan privasi. API dan job masih memakai koneksi yang sama sampai BE44. Cadangan database tetap memuat data lama sampai cadangannya dihapus (BE48). |
| 2026-12-27 | BE40 | `POST /v1/privacy/export` (login paling lama 10 menit) menjalankan job `create_data_export`; keadaan dan unduhannya hanya untuk sesi yang meminta, dan keluar dari akun menghapus filenya. ZIP berisi JSON berversi, CSV per tabel, dan transaksi dalam format impor. Semua tabel milik pengguna ikut dan isian terenkripsi ditulis terbaca; rahasia login tidak ikut. Disimpan di PostgreSQL per 1 MB, terenkripsi dengan kunci jurnal, dan dihapus setelah 24 jam. Isian yang bisa dibaca sebagai rumus diberi tanda petik, yang dibuang lagi saat impor. Test: impor ulang ke akun kosong memberi ringkasan portofolio yang sama, termasuk split, unit gratis, instrumen delisting, dan dua transaksi kembar; ke Iuno lain juga sama setelah split-nya dicatat. Test lain mencari tabel milik pengguna langsung di database dan gagal kalau ada yang belum diputuskan. Impor kini juga mengenali instrumen yang tidak aktif, menyimpan waktu sampai milidetik, dan menerima unit gratis. Aturannya di `docs/export.md`. | Dicoba lewat API dengan PostgreSQL sementara: minta, unduh, buka ZIP, lalu keluar. Belum dicoba di Vercel. Migration 0031 belum diterapkan ke Supabase karena kredensialnya tidak ada di sini. Belum ada halamannya; itu FE36, jadi pemberitahuan privasi baru berubah di sana. Unit dan harga pada dividen tidak ikut impor, seperti sebelumnya. Satu test sinkronisasi di web gagal acak saat komputer sibuk dan sudah diperbaiki. |
| 2026-12-27 | FE34 | Halaman `/settings/notifications`: aktifkan atau matikan perangkat ini, pilih empat jenis pengingat (tersimpan seketika), atur jam tenang, dan matikan perangkat lain. Izin browser baru diminta setelah tombolnya ditekan. Izin ditolak, pertanyaan ditutup, browser tidak mendukung, iPhone tanpa Iuno terpasang, server tanpa kunci, dan kunci server yang berganti masing-masing punya panduan dan test. Service worker menampilkan kalimat umum, menggabungkan yang sejenis, dan membuka `/notifications/<id>`, halaman baru yang menandai dibaca lalu pindah ke sumbernya (`GET /v1/notifications/{id}` baru). Keluar dari akun menghentikan notifikasi di browser itu. Panel notifikasi kini selalu punya tautan ke sumbernya dan ke pengaturan. Dicoba di Chromium dengan API sungguhan: pesan masuk ke service worker, klik dengan sesi yang sudah habis menuju login, lalu kembali ke instrumennya dan notifikasinya tercatat dibaca. | Pendaftaran ke layanan notifikasi sungguhan, iPhone, iPad, dan Android belum dicoba. Klik dari luar browser tidak bisa diotomatiskan, jadi event-nya dikirim dari dalam service worker. Kalau browser mengganti alamat pendaftarannya sendiri, pengguna harus mengaktifkan lagi. |
| 2026-12-27 | BE39 | Setiap notifikasi baru bisa ikut sampai ke perangkat lewat Web Push. `/v1/notification-settings` menyimpan pilihan per jenis (semuanya mati di awal) dan jam tenang dalam WIB (bawaan 22.00-07.00); `/v1/push-subscriptions` mendaftarkan browser, hanya untuk layanan notifikasi yang dikenal. Job `push_notification` disimpan dalam transaksi yang sama dengan notifikasinya, menunggu sampai jam tenang berakhir, melewati yang sudah dibaca, dan mengulang hanya untuk browser yang gagal. Isi pesannya cuma jenis dan ID; kalimat layar kunci ada di `packages/domain/src/notifications` dan tidak punya bagian yang bisa diisi. Test memeriksa semua kalimat terhadap daftar data terlarang, membuka enkripsi pesan yang dikirim, dan memastikan jawaban 404/410 menghapus langganan. `pnpm push:create-key` membuat kunci VAPID langsung ke `.env` tanpa menampilkannya. Pemberitahuan privasi naik ke versi 6, jadi persetujuan diminta lagi. Aturannya di `docs/notifications.md`. | Migration 0030 belum diterapkan ke Supabase. Jalankan `pnpm push:create-key` di komputermu, karena tanpa kunci tidak ada yang dikirim. Belum dicoba dengan layanan notifikasi sungguhan. Notifikasi sampai 2-3 menit setelah tercatat, karena job-nya dimulai oleh `tick`. FE34: tampilkan `PUSH_TEXTS` di service worker, pakai `tag` supaya kiriman ulang tidak tampil dua kali, hapus langganan saat keluar, dan daftar ulang kalau `publicKey` berubah. BE41: langganan dan pilihannya ikut terhapus bersama baris `users`. |
| 2026-12-27 | FE33 | Konflik diselesaikan di `/sync/conflicts/:id`: versi perangkat, server, dan semula per isian, dengan selisih yang ditandai. Transaksi: pilih satu versi atau "Ubah manual", dengan dampaknya pada kas, unit, dan modal dari endpoint baru `POST /v1/sync/conflicts/:id/preview`, yang menghitung lewat jalur yang sama dengan penyelesaiannya lalu membatalkannya. Jurnal: hanya isian yang bertabrakan yang ditanyakan, sisanya digabung otomatis dan ditampilkan. Dihapus di satu sisi, dihapus di kedua sisi, dan versi yang ternyata sama juga ditangani. `/sync` menampilkan konflik dari semua perangkat, dan item lain tetap terkirim. Kalau server berubah saat halaman terbuka, pilihannya dikosongkan dan isian manual tetap ada. | Dicek di Chromium pada 360 dan 1440 px dengan API asli dan database sementara: keempat jenis konflik diselesaikan sampai tersimpan. Belum dicoba di HP sungguhan. Ditemukan dan diperbaiki: isian nominal kehilangan satu angka kalau seluruh isinya diganti sekaligus, misalnya oleh isi otomatis ("350.000" menjadi "325000" tersimpan 32.500). Dua test katalog gagal setelah 20 Des karena tanggal harganya tetap, dan test konkurensi gagal kalau dijalankan sebagai root; keduanya diperbaiki. |
| 2026-12-25 | UI | Atas permintaan pengguna, tampilan semua halaman dirombak: spacing, hirarki, tipografi (Plus Jakarta Sans, disimpan di proyek), dan alurnya. Langit mengikuti jam di Jakarta, grafik nilai menjadi permukaan laut di Dashboard, dan bagian bulan yang terang selalu berarti kemajuan nyata. Kotak hanya untuk bagian yang bisa ditindaklanjuti, satu tindakan utama per halaman, dan halaman Pengaturan serta Kesehatan sistem sekarang menampilkan keadaan sebenarnya, bukan contoh. Aturannya di `docs/design.md`; halaman baru mengikutinya. "Catat transaksi" di menu sekarang tetap menautkan tujuan yang sedang dibuka di Portofolio. | Dicek di browser pada 360, 768, dan 1440 px dengan API asli dan database sementara; axe tanpa pelanggaran di halaman yang diperiksa. Belum dicoba di HP sungguhan, Safari, atau pembaca layar. `/settings` hanya merangkum dan menautkan; mengubah budget dan model AI, notifikasi, masa simpan, ekspor, dan hapus akun menunggu FE35 dan FE36. `/system-health` hanya mengecek API dan database; umur data dan job menunggu FE37. |
| 2026-12-25 | FE32 | Transaksi dan jurnal bisa dicatat, dikoreksi, dibatalkan, dan dihapus tanpa koneksi. Setiap perubahan ditulis dulu ke antrean terenkripsi di perangkat dengan ID yang tetap, lalu dikirim ke `/v1/sync/batch`: langsung, saat Iuno dibuka, saat koneksi kembali, lewat tombol di halaman Sinkronisasi (`/sync`), dan setelah Iuno ditutup kalau browsernya mendukung Background Sync. Web Lock mencegah dua tab mengirim bersamaan. Yang ditolak server kembali ke formulir dengan kesalahannya. Item yang belum terkirim, gagal, dan konflik diberi tanda, jumlahnya tampil di atas halaman, dan nilai portofolio, kas, serta progres tujuan mengatakan kalau ada yang belum termasuk. Keluar bertanya dulu selama antrean berisi. Pemberitahuan privasi naik ke versi 5, jadi persetujuan diminta lagi. Aturannya di `docs/offline.md`. Diuji dengan browser yang ditutup, jawaban yang hilang, dua tab, sesi yang habis, dan 100 operasi acak dengan putus koneksi: tepat 100 catatan di server. Catatan "Iuno belum bisa dihubungi" juga dibuat lebih pendek di HP. | Dicoba di Edge pada build produksi dan API asli, 360, 390, dan 1440 px. Belum dicoba di HP sungguhan atau Safari, yang tidak punya Background Sync: di sana perubahan baru terkirim saat Iuno dibuka lagi. Memilih versi pada konflik menyusul di FE33; sekarang halaman Sinkronisasi hanya menyebutkannya. Keluar tanpa koneksi tetap ditolak, karena sesi hanya bisa diakhiri di server. |
| 2026-12-25 | FE31 | Ringkasan, kepemilikan, 25 transaksi terbaru, tujuan, dan rekomendasi terakhir bisa dibaca tanpa koneksi, dengan waktu datanya di atas halaman. Salinannya di IndexedDB (Dexie), dienkripsi AES-GCM dengan kunci yang tidak bisa diekspor; batas perlindungannya dijelaskan di kode, `docs/offline.md`, dan pemberitahuan privasi versi 4, jadi persetujuan diminta lagi. Hanya kueri di daftar yang disimpan. Draf jurnal pindah dari localStorage ke tempat terenkripsi yang sama. Tombol yang butuh server menjelaskan alasannya saat terputus. Keluar menghapus semuanya, akun lain menghapus isi sebelumnya, sesi yang berakhir hanya menyisakan draf jurnal. Penyimpanan penuh mengorbankan salinan demi draf. Terhubung atau tidak ditentukan oleh `/v1/ready`, bukan oleh browser. Migrasi skema versi 1 ke 2 diuji tanpa kehilangan data. | Dicoba di Edge pada build produksi, 390 dan 1440 px, dengan server web dimatikan. Belum dicoba di Safari dan HP sungguhan. FE32: pakai skema versi 3, minta `navigator.storage.persist()`, dan kembalikan `OnlineButton` di formulir transaksi dan jurnal menjadi tombol biasa. FE38: glosarium belum ada, dan bisa menjadi data statis yang ikut tersimpan bersama aplikasi. |
| 2026-12-25 | FE30 | Service worker menyimpan kerangka aplikasi, 17 halaman statis, dan halaman offline, jadi Iuno terbuka tanpa koneksi. Katalog instrumen dijawab dari perangkat lalu diperbarui di belakang layar. Login, perubahan, SSE, portofolio, rekomendasi, dan data pribadi lain tidak pernah masuk Cache Storage. Versi baru menunggu sampai pengguna menekan "Perbarui"; pemberitahuannya ditahan selama ada isian, dan halaman tidak pernah dimuat ulang sendiri. Keluar menghapus semua cache. Ditulis sendiri, bukan Serwist: Serwist menyimpan halaman hasil pengalihan (login tersimpan sebagai Dashboard) dan tidak mengisi ulang setelah keluar. Alasan dan aturannya di `docs/offline.md`. Pesan galat saat tidak terhubung sekarang menyarankan memeriksa koneksi, bukan backend. | Dicoba di Edge pada build produksi: server dimatikan, versi baru dengan dua tab dan formulir terisi, lalu keluar. Belum dicoba di Safari dan HP sungguhan. Halaman detail instrumen dan rekomendasi masih memakai halaman offline; rekomendasi terakhir menyusul di FE31. BE46: `public/sw.js` baru ada setelah `next build`, pastikan ikut terkirim. |
| 2026-12-25 | FE29 | Iuno bisa dipasang di Android, iPhone/iPad, dan komputer. `public/icons` berisi PNG 192, 512, dan maskable 512 dengan area aman, ditambah `app/apple-icon.png` 180 dan `favicon.ico` sendiri. Manifest punya `id`, `scope`, tiga shortcut (Catat transaksi, Assistant, Jurnal), dan tiga screenshot dengan data contoh. Layar memakai seluruh tinggi perangkat: isi halaman, navigasi, dialog, dan panel menjauh dari poni dan bilah bawah, sedangkan langitnya tetap sampai ke tepi. Ajakan pasang muncul di Dashboard setelah onboarding selesai dan ada transaksi; "Jangan tampilkan lagi" diingat di perangkat, dan tombolnya tetap ada di Pengaturan. Di iPhone tampil langkah Add to Home Screen. Orientasi layar tidak lagi dikunci. Aset bawaan Next.js di `public` dihapus. Label nilai di grafik yang tertimpa garis sekarang tidak ditampilkan. | Dicek di Edge pada build produksi: manifest tanpa error, tanpa penghalang pemasangan, dan area aman lewat emulasi. Belum dipasang di HP sungguhan, dan langkah iPhone belum dicoba di Safari. |
| 2026-12-25 | BE38 | Transaksi dan jurnal yang diubah tanpa koneksi bisa dikirim lewat `POST /v1/sync/batch`, paling banyak 50 operasi. Setiap operasi dan hasilnya disimpan dalam satu transaksi database, jadi mengirim ulang, urutan terbalik, atau putus di tengah tetap menghasilkan tepat satu catatan. Perubahan lewat layanan yang sama dengan alamat API biasa. Jurnal digabung per kolom; transaksi dan hapus-lawan-ubah selalu menunggu pilihan pengguna lewat `GET /v1/sync/conflicts` dan `POST /v1/sync/conflicts/:id/resolve`. `GET /v1/sync/changes?cursor=` memberi perubahan dan penghapusan, dengan nomor urut dari trigger database, bukan jam. Isi jurnal di antrean dienkripsi dan ikut `pnpm journal:replace-key`; isi operasi yang selesai dihapus setelah masa simpan `syncPayloads`. Aturannya di `docs/sync.md`. Diuji dengan dua koneksi ke PostgreSQL sungguhan dan dicoba di API asli dengan database sementara. | Migration 0029 menunggu Supabase. FE32: kirim semua perubahan lewat batch dalam urutan dibuatnya, buat `id` dan `entityId` di perangkat, pecah batch kalau jawabannya 413, dan mulai lagi tanpa `cursor` kalau jawabannya `INVALID_CURSOR` tanpa menghapus antrean. Batch 50 operasi bisa memakan beberapa detik di Supabase, karena tiap operasi satu transaksi; pakai batch lebih kecil kalau terasa lama (BE46). Nama instrumen yang berubah tidak mengirim ulang transaksi lamanya. BE42 bisa menghitung baris `conflict` dan `failed`. |
| 2026-12-25 | FE28 | `/behavior` sekarang punya tiga tab. **Pola** menampilkan sinyal sebagai kejadian, bukan istilah psikologi, beserta keyakinan, arti, dan bukti yang bisa dibuka; pengguna bisa membenarkan, menyalahkan, mengoreksi bukti, menghapus, atau mematikan jenis polanya. **Tinjauan** menampilkan yang jatuh tempo, kualitas proses tanpa return, dan yang sudah diisi; satu tinjauan ada di `/behavior/reviews/[id]` dengan formulir, tunda, dan hasil yang terpisah dari prosesnya. Form keputusan menyebut kapan jeda pertimbangan selesai dan meminta alasan kalau rekomendasinya diterima lebih cepat. Notifikasi dan Dashboard membuka tab Tinjauan, dan `/behavior?entry=<id>` membuka satu jurnal. Dicoba di browser dengan API asli dan database sementara pada 360 dan 1440 px. | Belum dicoba di HP sungguhan atau dengan pembaca layar. Catatan koreksi disimpan tanpa enkripsi (BE36). Tampilannya akan ikut dirombak bersama halaman lain atas permintaan pengguna, sebelum BE38. |
| 2026-12-25 | BE37 | Tanggal tinjau di jurnal dan rekomendasi yang ditunda sekarang menjadi tinjauan di tabel `outcome_reviews`, yang ikut pindah, hilang, atau kembali bersama sumbernya. Nilai proses dihitung dari lima pemeriksaan (budget, batas risiko, alasan tertulis, jeda pertimbangan, pemicu pembatalan) memakai data yang berlaku pada hari transaksi. Hasil per transaksi tampil terpisah dengan benchmark dan penanda periode pendek, dan tidak pernah memengaruhi nilainya; test membuktikan keputusan rugi yang patuh bernilai tinggi dan sebaliknya. API `/v1/outcome-reviews` untuk melihat, mengisi, menunda, dan merangkum. Job harian memberi satu notifikasi untuk tinjauan yang jatuh tempo. Pelajaran dienkripsi dengan kunci jurnal dan ikut `pnpm journal:replace-key`. Aturannya ada di `docs/reviews.md`. Alurnya dicoba di API asli dengan database sementara. | Migration 0028 menunggu Supabase. Halamannya dibuat di FE28; sampai itu selesai, notifikasinya membuka `/behavior`. Angka batasnya keputusan produk dan belum ditinjau ahli. Pemberitahuan privasi versi 3 dilengkapi di tempat, karena versi itu belum pernah ditampilkan ke siapa pun. Instrumen yang faktanya belum diverifikasi tidak dinilai risikonya. BE40 perlu mengekspor tinjauan beserta pelajarannya, dan BE41 menghapusnya. |
| 2026-12-25 | BE36 | Iuno mencari lima pola di keputusan pengguna (FOMO, loss aversion, recency bias, risk drift, budget drift) dengan aturan tetap, bukti minimum, dan keyakinan, tanpa AI. Deteksi berjalan lewat job setelah transaksi, impor, keputusan, jurnal, atau profil berubah, dan di awal setiap rekomendasi. API `/v1/behavior/signals` untuk melihat, membenarkan, mengoreksi bukti, menolak, dan menghapus; bukti yang ditolak tidak memunculkan sinyal lagi, dan saklar per sinyal dipatuhi. Pengaruhnya terlihat di rekomendasi: jeda pertimbangan 24 jam, instrumen berisiko ditahan sampai profil dinilai ulang, dan nominal ditahan sampai kondisi keuangan disimpan ulang. Halaman detail rekomendasi mendapat bagian "Pola keputusanmu". Alurnya dicoba di API asli dengan database sementara dan di browser. Aturannya ada di `docs/behavior.md`. | Migration 0027 menunggu Supabase. Halaman untuk mengoreksi sinyal dan tampilan jeda dibuat di FE28; sekarang jeda baru terlihat sebagai teks dan pesan di kolom alasan. Angka batasnya keputusan produk, belum ditinjau ahli. Catatan koreksi disimpan tanpa enkripsi. Pembandingnya keputusan pengguna sendiri, belum base rate harga historis. Pemberitahuan privasi naik ke versi 3, jadi persetujuan dan izin AI diminta lagi. Harga yang jarang (lebih dari 10 hari) membuat pembelian tidak bisa dinilai. |
| 2026-12-25 | FE27 | Halaman `/portfolio/scenarios`: tujuh skenario siap pakai dan "Atur sendiri" (harga saham, suku bunga, pemasukan, lamanya, budget investasi), dengan sebelum dan sesudah untuk nilai portofolio, tiap kelas aset, tiap instrumen, tiap tujuan, dana darurat, dan kelayakan. Grafiknya punya tabel, asumsi yang dipakai tampil di samping hasil, dan tertulis bahwa ini simulasi, bukan perkiraan. Pilihannya tersimpan di alamat. Isian di luar batas tidak dihitung. Obligasi tanpa duration dan reksa dana obligasi disebut tidak dapat dihitung, lengkap dengan data yang kurang. Ditautkan dari Portofolio, Dashboard, Tujuan, dan Assistant. Tanda minus tidak lagi terpisah dari nominalnya di semua halaman. | Belum dicoba di HP sungguhan atau dengan pembaca layar. Tautan dari Assistant membuka halamannya tanpa skenario terpilih, karena API belum mengirim skenario yang ditanyakan. |
| 2026-12-25 | FE26 | Halaman Assistant memakai API: bertanya, progres langsung, batalkan, tanya lagi, riwayat dengan hapus, dan percakapan baru. Jawaban dipisah menjadi fakta, kesimpulan AI, asumsi, dan data yang kurang; tiap kalimat bisa dibuka sampai ke angka, tanggal, dan sumbernya, dan semua yang terkirim ke penyedia AI bisa dilihat. Data dipilih per jenis dengan jurnal mati sejak awal. Izin AI dan izin jurnal bisa diberikan dan dicabut di halaman ini, dengan perkiraan biaya dan sisa budget dari API. Budget habis, layanan terganggu, data kurang, dan masalah di server masing-masing punya langkah lanjutan. Rincian kepemilikan mendapat tautan "Tanya Assistant tentang instrumen ini". Simulasi lama dihapus. | Belum dicoba dengan penyedia AI sungguhan, HP sungguhan, atau pembaca layar. Pilihan data kembali ke bawaan setiap halaman dimuat ulang. Tautan ke pengaturan budget menunggu FE35. |
| 2026-12-24 | BE35 | API Assistant: percakapan, pertanyaan lanjutan, progres langsung, pembatalan, riwayat, dan penghapusan. Iuno menentukan maksud pertanyaan tanpa AI (portofolio, kepemilikan, skenario, istilah, atau permintaan rekomendasi), mengumpulkan data sesuai jenis yang diizinkan, lalu memeriksa jawaban AI terhadap data itu sebelum menampilkannya. Pertanyaan "beli apa" selalu diarahkan ke permintaan rekomendasi. Percakapan dienkripsi dengan kunci jurnal dan dihapus menurut masa simpan. Email, ID, catatan transaksi, transaksi satu per satu, dan perasaan di jurnal tidak pernah dikirim. Pemberitahuan privasi naik ke versi 2, jadi pengguna diminta menyetujuinya lagi. Aturannya ada di `docs/assistant.md`. | Migration 0026 menunggu Supabase. Belum pernah dikirim ke penyedia AI sungguhan karena belum ada key; model baru bisa dipakai setelah lolos dua rangkaian uji (47 kasus penjelasan dan 40 kasus Assistant). Teks pertanyaan dikirim apa adanya, jadi hal pribadi yang diketik pengguna di sana ikut terkirim; halaman FE26 perlu mengatakannya. |
| 2026-12-24 | BE49 | Adapter Anthropic (SDK resmi), Google Gemini (REST), dan server kompatibel-OpenAI lulus contract test yang sama dengan OpenAI. `GET /v1/ai/models` menampilkan 8 model beserta harga, status evaluasi, dan alasan kalau tidak bisa dipilih. Pilihan model dan cadangan disimpan di pengaturan (migration 0025). Setiap permintaan memeriksa lagi key, harga, evaluasi, saklar, izin, dan budget gabungan untuk model yang dipakai; cadangan mati sampai kamu memilihnya dan tidak menambah batas dua permintaan. Layar persetujuan memperingatkan soal Gemini paket gratis. 38 kerusakan sengaja tertangkap test. Alurnya dicoba di API asli dengan database sementara dan server tiruan lewat jaringan lokal: ditolak sebelum disetujui, dipakai setelahnya, dan kembali ke kalimat baku saat servernya mati. | Menunggu Supabase (migration 0025) dan API key: tidak ada key di `.env`, jadi keempat adapter **belum dicoba langsung** dan belum ada model yang lolos evaluasi. Rekaman jawabannya ditulis mengikuti dokumentasi resmi. Gerbang evaluasi kini juga berlaku untuk model bawaan server, jadi AI tetap mati sampai `pnpm ai:eval:live` dan `pnpm ai:eval --save` dijalankan. Fitur `fallbacks` Anthropic sengaja tidak dipakai karena meneruskan permintaan ke model yang belum dinilai. Halaman pemilihannya di FE35. |
| 2026-12-24 | BE34 | `packages/ai/evals` berisi 47 keadaan buatan dalam delapan kategori, 47 jawaban acuan yang harus diterima, dan 100 jawaban salah yang harus ditolak dengan alasan yang tepat sama. Gerbangnya berjalan di setiap `pnpm check` tanpa key: menghilangkan satu jenis pelanggaran mana pun dari validator membuatnya gagal, dan tiap aturan kalimat dibutuhkan oleh paling sedikit satu contoh. Jawaban yang lolos validator diperiksa lagi oleh kode terpisah. `pnpm ai:eval:live --limit <rupiah>` menilai model sungguhan dan berhenti sebelum batasnya terlewati; jawabannya direkam, bisa dilanjutkan, dan dinilai ulang oleh `pnpm ai:eval --save` beserta perbandingan dengan hasil sebelumnya. Syarat lulusnya ada di `docs/ai.md`. Sembilan belas kerusakan sengaja tertangkap test. | Belum ada model yang dinilai: butuh `OPENAI_API_KEY`. Mode langsung baru dicoba dengan tiruan OpenAI di komputer ini. Syarat 90% jawaban bisa dipakai dan 0 jawaban yang menuruti teks di data adalah keputusan Iuno. Jawaban model sungguhan mungkin membuka kasus baru untuk validator. BE49 memakai `evals/results` untuk menentukan model yang boleh dipilih. |
| 2026-12-24 | BE33 | Setelah keputusan jadi, model menulis ulang kalimatnya lewat `AiGateway`, satu-satunya jalan ke model. Sebelum mengirim, gerbang itu memeriksa key, saklar `aiEnabled` di pengaturan, persetujuan untuk provider yang dipakai, dan budget bulanan, lalu memesan biaya terbesar permintaan itu dalam transaksi terkunci, jadi permintaan bersamaan tidak bisa memakai sisa budget yang sama (diuji dengan dua koneksi PostgreSQL). Jawaban yang melanggar diminta sekali lagi bersama daftar pelanggarannya; kalau tetap salah, atau AI gagal, kalimat baku Iuno yang dipakai dan alasannya tampil di halaman detail. Aksi, nominal, unit, dan keyakinan selalu dari Iuno. Pemakaian dicatat di `ai_usage_events` (migration 0024) tanpa isi data atau jawaban, dan diringkas `GET /v1/ai/usage`. Rekomendasi menyimpan provider, model, prompt, bentuk jawaban, dan validatornya. Lima belas kerusakan sengaja tertangkap test, dan alurnya berjalan di API asli dengan pengganti OpenAI lokal. | Belum pernah mengirim permintaan ke OpenAI yang asli, karena `OPENAI_API_KEY` belum ada; biaya sebenarnya juga belum diketahui (perkiraan sekitar Rp2.800 per rekomendasi dengan `gpt-5.6-sol`). Migration 0024 menunggu Supabase. Kurs untuk budget adalah nilai tetap `AI_IDR_PER_USD` (bawaan Rp21.000) dan perlu disesuaikan kalau rupiah berubah jauh. Saklar AI, budget, dan pemakaian belum ada halamannya (FE35). Satu percobaan job rekomendasi kini paling lama 3 menit, jadi durasi fungsi untuk worker di BE46/BE47 minimal 180 detik. BE35 perlu memperluas nilai `purpose` di `ai_usage_events`. |
| 2026-12-24 | BE32 | Validator murni di `packages/ai/src/validation` membandingkan jawaban AI dengan data yang dikirim: hasil, keyakinan, dan alokasi harus sama; fakta harus ada dan berkaitan; semua temuan harus dibahas. Angka dibaca dari teks bebas (Rp, ribu/juta, persen, tanggal, unit, lot, dan bilangan dalam kata), lalu dicocokkan dengan fakta yang disebut di butir itu, termasuk satuan, arah naik/turun, dan pemilik angkanya. Janji hasil, perkiraan harga, perintah transaksi, nama asing, tautan, dan perintah tersusup ditolak. Batas pembulatan tertulis di `docs/ai.md`. Mengubah satu digit mana pun di jawaban contoh selalu ketahuan. | Memeriksa apa yang tertulis, bukan mutu penalaran; janji dengan kata yang tidak dikenal bisa lolos, jadi BE34 perlu menambah kasus dari jawaban model sungguhan. Bilangan kecil dalam kata seperti "dua hal" tidak diperiksa. Belum dipakai saat membuat rekomendasi (BE33). Potongan kalimat di daftar pelanggaran berasal dari model, jadi jangan ditulis ke log. |
| 2026-12-24 | BE31 | `packages/ai` berisi interface `AiProvider`, adapter OpenAI, tiruan untuk test, registry model dengan harga dan batas, konteks dengan daftar isian yang diizinkan, skema jawaban, dan prompt berversi. Isian di luar daftar ditolak sampai ke bagian terdalam, ID pengguna disamarkan, dan data dipisah dari instruksi. Model hanya boleh membahas temuan Iuno dan menyalin angka yang sudah ditulis Iuno. `AI_PROVIDER`, `AI_MODEL`, dan `OPENAI_API_KEY` dibaca dari `.env`. `GET /v1/consents` kini menyebut provider yang dipakai, jadi web tidak lagi menuliskan namanya sendiri, dan izin untuk provider lama tidak dianggap berlaku. Penjelasan ada di `docs/ai.md`. | Belum pernah dicoba dengan API key sungguhan; rekaman jawaban OpenAI ditulis dari dokumentasinya. Package belum dipanggil saat membuat rekomendasi (BE33). Berbeda dari PRD: `data_as_of` dan disclaimer ditambahkan Iuno, bukan model, dan cache prompt dimatikan karena lebih mahal untuk satu pengguna. Vercel AI SDK tidak dipakai; alasannya di `docs/ai.md`. `gpt-6.2-sol` lebih murah dari model di PRD dan sudah terdaftar; pilih setelah evaluasi BE34. BE32 perlu menerima angka dari `neededBy`, `reviewOn`, `prices`, `targetAllocation`, dan `priceBuffer`, yang bukan fakta. |
| 2026-12-24 | FE25 | Seluruh isi Dashboard berasal dari data yang tercatat: nilai dan grafik return, hal yang perlu diperhatikan, tujuan utama, setoran rutin, rekomendasi terakhir, alokasi, dan kepemilikan. Bagian perhatian memeriksa kas, harga usang, alokasi yang menyimpang lebih dari 5 poin persen, dana darurat, profil risiko, dan tinjauan yang jatuh tempo; kalau satu pemeriksaan gagal, halaman mengatakannya dan tidak menyatakan semuanya baik. Setiap bagian memuat, gagal, dan kosong sendiri-sendiri. `GET /v1/portfolio/contributions` menghitung setoran 12 bulan dan jumlah bulan berturut-turut menurut WIB. Sembunyikan nominal berlaku untuk semua angka dan grafik, dan tersimpan di perangkat. Sumbu grafik tidak lagi membesar-besarkan selisih kecil. `lib/mock-data.ts` dihapus. Diuji dengan 53 test Dashboard, 38 kerusakan yang disengaja dan semuanya tertangkap, seluruh test web dengan jam digeser 45 hari, serta browser 1440 dan 360 px dengan API asli di database sementara. | Halaman Assistant masih memuat angka contoh tanpa label; digantikan di FE26. Batas penyimpangan 5 poin persen adalah keputusan Iuno di `docs/portfolio.md` dan belum ditinjau ahli keuangan. Belum dicoba di HP sungguhan atau pembaca layar. |
| 2026-12-24 | FE24 | Halaman `/behavior` berisi jurnal sungguhan: tulis, ubah, hapus dengan "Urungkan", cari, saring menurut perasaan dan instrumen, dan lihat entri yang tanggal tinjaunya sudah tiba. Entri bisa ditautkan ke instrumen, transaksi, atau rekomendasi, dan izin AI per entri mati sampai dinyalakan. Draf tersimpan di perangkat saat mengetik dan pulih setelah tab tertutup atau sesi habis; izin AI tidak ikut pulih, dan draf dihapus saat keluar. Entri yang diubah dari tempat lain tidak tertimpa diam-diam. Tanpa `JOURNAL_ENCRYPTION_KEYS`, API menjawab 503 `JOURNAL_UNAVAILABLE` dan halaman menjelaskan sebabnya. Diuji dengan 35 test, 35 kerusakan yang disengaja, dan browser 1440 dan 360 px dengan API asli di database sementara. | Draf di perangkat belum dienkripsi; FE31 memindahkannya ke penyimpanan terenkripsi. Membuka halaman tanpa koneksi juga bagian FE31. Bilah tab untuk Pola dan Tinjauan ditambahkan di FE28. Belum dicoba di HP sungguhan atau pembaca layar. |
| 2026-12-24 | FE23 | Bagian "Keputusanmu" di `/recommendations/[id]`, setelah alasan dan risiko: terima, tolak, atau tunda, tanpa pilihan atau nominal yang sudah terisi. Menerima rekomendasi beli membutuhkan nominal aktual dan centang bahwa pengguna membeli sendiri di luar Iuno; tolak dan tunda membutuhkan alasan, tunda juga tanggal tinjau. Nominal di atas usulan dan hasil yang sudah tidak terbaru diberi peringatan, dan disclaimer tampil di formulirnya. Keputusan bisa diubah dengan menambah yang baru; yang lama tetap terlihat. Setelah diterima, "Catat pembelian" membuka formulir transaksi yang terisi jenis, instrumen, nominal, dan tujuannya, dan baru tersimpan setelah pengguna mengirimnya. Transaksi yang tertaut tampil di bagian yang sama. Diuji dengan 23 test, 30 kerusakan yang disengaja (satu baru tertangkap setelah test-nya ditambah), dan browser 1440 dan 360 px dengan API asli di database sementara. | Belum dicoba di HP sungguhan atau pembaca layar. Keputusan terakhir belum tampil di daftar riwayat rekomendasi. Jeda saat sinyal FOMO aktif ditambahkan di FE28. |
| 2026-12-24 | BE30 | `POST /v1/recommendations/:id/decision` mencatat terima, tolak, atau tunda dengan nominal aktual, alasan, perasaan, dan tanggal tinjau. Keputusan baru menambah entri; yang lama tidak bisa diubah, juga langsung di database. Transaksi bisa ditautkan ke rekomendasi yang sudah diterima (`recommendationId`), dan koreksi dari web tidak melepas tautannya. Iuno tidak pernah membuat transaksi sendiri. `/v1/journal` menyimpan tesis, ekspektasi, perasaan, tanggal tinjau, tautan, dan izin AI per entri (bawaan: tidak), dengan pencarian, hapus, dan pulihkan. Ketiga teksnya dienkripsi AES-256-GCM per isian dengan kunci berversi dari `JOURNAL_ENCRYPTION_KEYS`; `pnpm journal:replace-key` mengenkripsi ulang ke kunci baru. Tanpa kunci, jurnal menjawab 503. Entri terhapus hilang permanen setelah masa simpan di Pengaturan. Diuji dengan 36 test baru, termasuk yang membaca semua tabel untuk memastikan isi jurnal tidak terbaca, 32 kerusakan yang disengaja dan semuanya tertangkap, serta API asli dengan database sementara sampai ganti kunci. Aturannya ada di `docs/journal.md` dan `docs/recommendations.md`. | Migration 0023 belum diterapkan karena Supabase belum bisa dihubungi; isinya menambah kolom, dan tabel jurnal harus kosong (belum ada kode yang pernah mengisinya). Alasan keputusan tidak dienkripsi, karena keputusan tidak bisa diubah sehingga kuncinya tidak bisa diganti. Pencarian teks membuka entri satu per satu, jadi melambat di jurnal yang sangat panjang. BE41 perlu menangani hapus akun, karena keputusan sekarang tidak bisa dihapus. Test toast di `goals.test.tsx` yang kadang gagal di CI diperbaiki di `apps/web/test/setup.ts`. |
| 2026-12-24 | FE22 | `/recommendations/[id]` menampilkan hasil dari API: action, rencana uang (nominal, unit atau lot, biaya, cadangan harga, sisa kas), alasan, risiko, asumsi, pilihan lain, kapan hasilnya tidak berlaku, keyakinan dengan alasannya, permintaan asal, dan semua versi. Setiap kalimat yang memuat angka bisa dibuka untuk melihat nilai, rumus, sumber, dan waktunya. Skor tampil per komponen dan per ukuran, dan kandidat yang ditolak menampilkan semua alasannya. Peringatan muncul setelah harga melewati `freshUntil` atau tanggal tinjau ulang lewat, dengan tautan untuk meminta yang baru. `/recommendations` berisi riwayat dengan filter hasil di alamat, dan ada di menu. Halaman status dan pemberitahuannya kini menuju hasil lengkap. Di kontrak, istilah fakta, skor, dan batas menjadi enum, dan fakta menyimpan kelas aset atau penerbit yang dimaksud (migration 0022, hanya menambah kolom). Contoh lama dan `/recommendations/demo` dihapus. Diuji dengan 35 test baru di web dan 4 di API, 20 kerusakan yang disengaja dan semuanya tertangkap, serta API asli dengan database sementara di 1440 dan 360 px. | Migration 0022 belum diterapkan karena Supabase belum bisa dihubungi. Kartu rekomendasi di Dashboard masih contoh sampai FE25. Asumsi baru bisa dibaca, belum bisa dikonfirmasi satu per satu. Belum dicoba di HP sungguhan atau dengan pembaca layar. |
| 2026-12-24 | FE21 | Halaman status `/recommendations/requests/[id]` menampilkan enam tahap yang benar-benar terjadi, tanpa persentase, dan mengumumkannya lewat live region. Tahap datang lewat SSE; kalau alirannya ditolak, terus putus, atau tidak didukung browser, halaman beralih ke polling. Event yang datang dua kali diabaikan, event yang hilang membuat statusnya dimuat ulang, dan jawaban lama tidak memundurkan tahap. Gagal teknis, waktu habis, dibatalkan, dan data tidak cukup punya judul dan langkah lanjut masing-masing. Ada tombol batalkan, coba lagi (permintaan baru, klik ganda tetap satu), dan "Lanjutkan di latar belakang": permintaannya diikuti dari halaman mana pun, lalu muncul pemberitahuan. Diuji dengan 27 test, 17 kerusakan yang disengaja (15 langsung tertangkap; satu ternyata baris berlebihan yang lalu dihapus, dan satu tertangkap setelah test-nya ditambah), dan API asli dengan database sementara di 360 dan 1440 px: tahap muncul 0,3-0,5 detik setelah terjadi lewat proxy Next.js, dan halaman pulih setelah API dimatikan. | Tautan ke rekomendasi lengkap menyusul di FE22; sekarang yang tampil ringkasannya. Pemberitahuan latar belakang hilang kalau tab ditutup atau dimuat ulang (push: BE39). Mesinnya selesai di bawah 1 detik, jadi tahap yang berjalan lama baru dicoba dengan event buatan, belum dengan AI (BE33). Tangkapan layar 360 px dari panel browser terpotong karena skala layar, jadi lebar isinya diperiksa lewat ukuran elemen. |
| 2026-12-24 | FE20 | Formulir `/recommendations/new`: tujuan, nominal, konfirmasi kas bebas, pembelian lain, jangka waktu (mengikuti tujuan sampai diubah), kelas aset, instrumen tertentu, pengecualian, dan tingkat risiko. Panel dana dihitung langsung dengan aturan `evaluateCashBufferGate` yang sama dengan API, termasuk akibat dana darurat yang belum penuh. Nominal di atas kas bebas ditolak; di atas budget bulanan hanya diperingatkan. Profil yang kurang atau perlu dinilai ulang disebut semuanya dengan tautan langsung, dan isian tidak hilang kalau profil berubah saat formulir terbuka. Bisa dibuka terisi dari Tujuan, Watchlist, dan detail instrumen lewat `?goal=`, `?instrument=`, `?class=`, `?amount=`. Diuji dengan 34 test baru, 17 kerusakan yang disengaja (semua tertangkap), dan API asli dengan database sementara: klik ganda membuat satu permintaan. | Halaman status `/recommendations/requests/[id]` masih sederhana (FE21), dan hasilnya baru bisa dibuka setelah FE22. `/settings/finances` dan `/settings/risk-profile` dibuat supaya tautan perbaikan profil punya tujuan; FE35 perlu memasukkannya ke halaman Pengaturan. Panel dana memakai batas dana darurat bawaan 1 bulan; kalau kebijakan tersimpan nanti berbeda, batasnya perlu dibaca dari API. Belum dicoba di HP sungguhan atau dengan pembaca layar. |
| 2026-12-24 | BE29 | Progres job rekomendasi: tiap tahap (`data`, `eligibility`, `scoring`, `allocation`, `explanation`, `validation`) disimpan sebagai event bernomor di `recommendation_job_events`, dikirim lewat SSE `GET /v1/recommendation-jobs/:id/events` dengan heartbeat 15 detik dan `Last-Event-ID`, dan sama persis dengan `events` di `GET /v1/recommendation-jobs/:id` untuk polling. Koneksi ditutup server setelah 50 detik; 204 berarti tidak perlu menyambung lagi. `POST …/cancel` menghentikan pekerjaan sebelum tahap berikutnya, dan `POST …/retry` membuat permintaan baru dengan isian yang sama (`JOB_CONFLICT` kalau job belum gagal atau batal). Batas waktu per tahap, per percobaan (2 menit), dan total (10 menit) ada di [recommendations.md](docs/recommendations.md). Hasil diperiksa `assertPublishable` sebelum terbit. `onGivenUp` di job menjadi `onFailure`, dipanggil setiap percobaan gagal. Test: putus lalu sambung tanpa kehilangan event, batal sebelum setiap tahap dan bersamaan di dua koneksi PostgreSQL, timeout, akun lain ditolak, dan 14 kerusakan yang disengaja. Dicoba juga di server API asli dengan database sementara. | Migration 0021 menunggu Supabase. FE21 memakai `events` yang sama untuk SSE dan polling, dan perlu memastikan proxy Next.js tidak menahan aliran. BE33: tahap `explanation` sudah punya batas 60 detik; panggilan AI yang sedang berjalan baru berhenti di batas tahap, jadi pemeriksaan pembatalan di tengah panggilan perlu ditambahkan di sana. BE46: fungsi worker butuh durasi paling sedikit 3 menit, dan aliran SSE 50 detik. |
| 2026-12-24 | BE28 | Rekomendasi tanpa AI: `POST /v1/recommendation-requests` memeriksa profil lalu menjawab 202, job `create_recommendation` membekukan snapshot, menilai, membagi uang, dan menyimpan semuanya dalam satu transaksi. Hasilnya dibaca lewat `GET /v1/recommendation-jobs/:id`, `GET /v1/recommendations/:id`, dan riwayat ber-cursor dengan filter aksi. Penjelasannya templat Bahasa Indonesia; setiap angka punya fakta dengan nilai, waktu, versi, dan sumber. `reconstruct()` menghitung ulang dari snapshot. Aturannya di [recommendations.md](docs/recommendations.md), versi `decision-v1` dan `snapshot-v1`. Job kini punya `onGivenUp`, supaya permintaan yang gagal tidak menggantung. Test: keenam aksi, rekonstruksi identik setelah harga, profil, tujuan, dan katalog berubah, kiriman ganda, crash sebelum menerbitkan, akun lain, dan 11 kerusakan yang disengaja. Dicoba juga di server API asli dengan database sementara: selesai dalam 0,1 detik. | Migration 0020 menunggu Supabase. Urutan aksi dan ambang kepercayaan adalah keputusan produk, belum ditinjau ahli keuangan. FE20 menautkan tiap `errors[].path` `profile.*` ke halamannya dan hanya menawarkan tujuan aktif. BE29 memakai `recommendation_requests.status` untuk progres dan pembatalan; `createRecommendation` sudah tidak menerbitkan apa pun kalau statusnya bukan `pending` atau `evaluating`. BE33 mempertahankan templat ini sebagai cadangan; skor di kalimat dibulatkan, jadi pemeriksaan angka butuh toleransi pembulatan. BE41: snapshot tidak bisa dihapus lewat trigger, jadi penghapusan akun perlu jalan khusus. |
| 2026-12-24 | BE27 | Simulasi skenario lewat `POST /v1/scenarios`: suku bunga, penurunan pasar, pemasukan yang hilang, dan perubahan kontribusi, boleh digabung. Hasilnya keadaan sekarang dan sesudahnya untuk nilai portofolio, porsi per kelas terhadap batas, tujuan, dana darurat, dan kelayakan; tidak ada yang disimpan. `GET /v1/scenarios` memberi tujuh pilihan siap pakai, batas parameter, dan asumsinya. Aturannya di [scenarios.md](docs/scenarios.md), versi `scenario-v1`. Obligasi dinilai ulang dari semua pembayarannya, dan durasinya ikut ditampilkan. Penilaian portofolio di ringkasan dipindah ke `apps/api/src/portfolio/value-ledger.ts` supaya dipakai bersama. Test: tanpa perubahan hasilnya persis sama dengan ringkasan, obligasi tanpa durasi dilaporkan tidak dapat dihitung beserta data yang kurang, isi database tidak berubah, dan 27 kerusakan yang disengaja. | Bagian penurunan per kelas aset adalah keputusan produk, belum ditinjau ahli keuangan. Dampak bunga untuk reksa dana obligasi tidak dapat dihitung karena belum ada sumber durasinya; saham tidak diperkirakan. FE27 memakai `limits` dan `presets` dari API, menampilkan `uncertainValue`, dan menjelaskan bahwa `null` di `cashFlow` berarti kondisi keuangan belum diisi. |
| 2026-12-24 | BE26 | Uang dibagi ke pembelian yang benar-benar bisa dilakukan oleh `packages/domain/src/allocation`; aturannya di [allocation.md](docs/allocation.md). Semua kombinasi paling banyak 3 pembelian dicoba, lalu dinilai: 60% kedekatan ke target, 30% skor di dalam jenisnya, 10% biaya. Lot, minimum pembelian, biaya, cadangan kenaikan harga (saham 3%), batas kelas dan penerbit, serta cadangan kas selalu dipatuhi. Selama dana darurat belum penuh, uang hanya masuk pasar uang. Tanpa pembelian, hasilnya `ACCUMULATE_CASH` atau `HOLD` dengan uang yang harus ada, kekurangannya, perkiraan bulan, dan kendalanya. Test: skenario Rp200.000 terbeli dan tidak terbeli, 3.000 kasus acak yang diperiksa ulang dengan hitungan terpisah, uang minimum yang disebut terbukti tepat sampai sen, pembanding yang mencoba semua nominal, dan 27 kerusakan yang disengaja. | Bobot rencana, cadangan harga, dan batas 24 bulan adalah keputusan produk, belum ditinjau ahli keuangan. Belum dipanggil API; itu BE28. BE28 harus mengirim target alokasi: kalau tidak ada tujuan, pakai saran alokasi dari jangka waktu dan risiko, lalu sebutkan sebagai asumsi. `portfolioValueMinor` diambil dari hasil kelayakan, dan `monthlyContributionMinor` dari budget investasi bulanan. Data tidak lengkap (`INSUFFICIENT_DATA`), `WATCH`, dan `REVIEW` diputuskan BE28, bukan di sini. |
| 2026-12-24 | BE25 | Kandidat yang lolos diberi skor 0–100 dan diperingkat di dalam jenisnya oleh `packages/domain/src/scoring`; semua ukuran, ambang, dan alasannya ada di [scoring.md](docs/scoring.md), yang dicocokkan dengan kode oleh test. Setiap ukuran membawa nilai mentah, bobot, dan `factId`. Data yang tidak ada tidak memberi poin dan menurunkan kelengkapan serta keyakinan. Return masa lalu menentukan paling banyak 10 poin; kebijakan yang melewatinya ditolak. Tabel `recommendation_policy_versions` (migration `0019`) menyimpan bobot, normalisasi, batas usia harga, aturan kelayakan, dan batas porsi. Isinya tidak bisa diubah atau dihapus, bobot harus berjumlah 100%, dan paling banyak satu versi yang aktif. Versi 1 memakai bobot PRD. Kandidat dan rekomendasi hanya bisa merujuk versi yang ada. Test: hitungan tangan, masukan sama memberi keluaran identik, bobot baru butuh versi baru, dan 23 kerusakan yang disengaja. | Migration belum diterapkan ke Supabase. Ambang tiap ukuran adalah keputusan produk, belum dikalibrasi dan belum ditinjau ahli keuangan. Saham jarang mendapat skor penuh karena belum ada sumber laporan keuangan dan nilai transaksi. Obligasi korporasi dan SBN tradable tidak punya ukuran, jadi mengaktifkannya butuh versi baru. Untuk BE28: muat kebijakan dengan `loadActivePolicy`, kirim `policy.eligibility` ke mesin kelayakan, pakai `policy.exposureLimits` hanya kalau pengguna belum mengatur sendiri, dan pakai `portfolioValueMinor` dari hasil kelayakan. |
| 2026-12-24 | BE24 | Mesin kelayakan di `packages/domain/src/eligibility` menilai setiap kandidat terhadap 23 alasan penolakan dan mengembalikan semuanya, lengkap dengan nilai aktual dan batasnya; aturannya di [eligibility.md](docs/eligibility.md). Dana darurat bertingkat: di bawah 1 bulan pengeluaran tidak ada yang boleh dibeli, sampai target hanya pasar uang. Kebutuhan likuiditas kini mengurangi uang yang bisa diinvestasikan. SBN ritel dikenali dari serinya (ORI, SR, SBR, ST); obligasi tradable dan korporasi nonaktif. Keputusan: saham dan obligasi satu perusahaan butuh skor pengetahuan 50, jangka waktu dari kuesioner dipakai kalau tidak ada tujuan, toleransi rugi tidak menyaring. Migration `0018` membolehkan kandidat tanpa harga dan memastikan yang lolos selalu punya harga dan tidak punya alasan penolakan. Test: satu kasus per alasan, 8.000 kandidat acak yang diperiksa ulang dengan hitungan terpisah, dan 22 kerusakan yang disengaja. | Migration belum diterapkan ke Supabase. Mesin ini belum dipanggil API; itu BE28, yang perlu mengirim `PRICE_MAX_AGE_DAYS` sebagai `priceMaxAgeDays` dan menyimpan nilai serta batas tiap alasan. Untuk BE26: pakai `calculateSmallestPurchase`, `calculateOrderFee`, dan penyebut porsi yang sama (kas ledger atau uang siap pakai, mana yang lebih besar). Masa penawaran SBN ritel tidak diketahui, jadi BE28 perlu mengingatkan pengguna untuk mengeceknya. Reksa dana terproteksi selalu tertolak karena katalog tidak menyimpan jatuh temponya. `minimumPurchase` di katalog menghitung minimum obligasi dari harga, sedangkan mesin ini dari nilai pokok, jadi angkanya bisa sedikit berbeda. |
| 2026-12-24 | FE19 | Halaman `/explore/compare?ids=` menaruh 2–4 instrumen sekelas berdampingan: tujuan dan jangka waktu, risiko, hasil di masa lalu, biaya, likuiditas, pembelian, dan kualitas data. API baru `GET /v1/instruments/compare` memutuskan apa yang sepadan; kelas aset yang berbeda ditolak, sedangkan kategori, tolok ukur, atau jangka waktu yang jauh berbeda diperingatkan. Semua metrik berakhir di hari yang sama, yaitu hari terakhir yang harganya dimiliki semua instrumen. Data kosong ditulis beserta alasannya, dan tidak ada label atau warna yang menandai pemenang. Instrumen dipilih dari katalog (kotak "Bandingkan"), halaman detail, atau halaman perbandingan sendiri; alamatnya bisa disalin. Di ponsel, kolom label tetap terlihat saat digeser dan nama instrumen diulang di tiap kelompok. Aturannya ada di `docs/instruments.md`. Kupon seperti 6,625% kini tampil utuh, juga di halaman detail. 48 test baru; dua puluh lima kerusakan yang disengaja tertangkap. Dicoba di browser dengan API asli dan database sementara pada 360 px dan 1440 px | Batas jangka waktu yang dianggap jauh berbeda (lebih dari 2 kali dan 12 bulan) adalah keputusan Iuno. Belum dicoba di HP sungguhan atau dengan pembaca layar |
| 2026-12-23 | BE23 | `GET /v1/instruments/:id/metrics` menghitung metrik menurut kelas aset: reksa dana dan saham (return 1, 3, dan 5 tahun, volatilitas, drawdown, bulan yang naik, selisih dengan tolok ukur, biaya), serta obligasi (YTM, current yield, durasi, pengaruh kenaikan bunga). Setiap nilai punya `factId` di `calculated_facts` yang tidak bisa diubah, dan masukan yang sama hanya disimpan sekali. Data yang kurang menghasilkan alasan, bukan 0. Job `calculate_metrics` berjalan setelah ada harga baru dan sekali setiap hari. Obligasi punya dua isian baru, jadwal kupon dan pokok per unit, karena YTM butuh keduanya. Rumus, data minimum, dan asal nilai acuan ada di `docs/formulas.md`: contoh resmi Excel `YIELD` dan `DURATION`, serta skrip Python dengan metode berbeda. Property test 500 obligasi acak: harga par selalu memberi YTM sama dengan kupon. Sembilan belas kerusakan yang disengaja tertangkap. Dicoba di API asli lewat formulir di browser (360 dan 1440 px), dan YTM-nya sama dengan hitungan terpisah | Migration `0017` belum diterapkan ke Supabase. PER, PBV, ROE, utang, dan nilai transaksi saham selalu `no_source`, karena Iuno belum punya sumber laporan keuangan dan volume. Return saham belum termasuk dividen. Selisih dengan tolok ukur bukan Jensen's alpha. Pajak kupon dan pelunasan lebih awal belum dihitung. Ambangnya belum ditinjau ahli keuangan. Metriknya belum tampil di halaman detail; FE19 menampilkannya di perbandingan |
| 2026-12-23 | FE18 | Jelajahi punya tab Watchlist (`/explore?tab=watchlist`) dan tombol "Pantau" di katalog serta halaman detail. Tiap instrumen menampilkan alasan, catatan, jarak ke target, usia dan mutu harga, tanggal tinjau, dan apakah pembelian paling sedikit masih masuk budget bulanan beserta selisihnya. Yang perlu perhatian tampil lebih dulu, dan jumlahnya ada di tab. Hapus langsung berlaku dan bisa diurungkan selama 15 detik. Panel notifikasi di app shell memakai `/v1/notifications`: jumlah yang belum dibaca, tautan ke instrumen, tandai semua dibaca, dan yang lebih lama. API kini menerima tanggal tinjau yang sudah lewat, supaya hapus yang diurungkan bisa memulihkannya. Fokus yang hilang di perangkat lambat setelah "Muat berikutnya" atau "Periksa file" juga diperbaiki. 32 test baru; empat belas kerusakan yang disengaja tertangkap. Dicoba di browser dengan API asli dan database sementara pada 360 dan 1440 px. | Minimum pembelian saham tertulis "Belum diketahui" sampai minimum pembeliannya diisi di data instrumen, walaupun lot dan harganya ada. Belum dicoba di HP sungguhan atau dengan pembaca layar. |
| 2026-12-23 | BE22 | `/v1/watchlist` menyimpan alasan, catatan, target harga (turun sampai atau naik sampai), target imbal hasil, dan tanggal tinjau per instrumen, dengan `If-Match` dan `Idempotency-Key`. Tiga alert diperiksa setelah harga dicatat, diimpor, atau diambil otomatis, setelah watchlist diubah, dan tiap hari lewat job `check_alerts`: target tercapai, harga usang, dan tinjauan jatuh tempo. Alert yang sama diberitahukan paling banyak sekali per 7 hari, jadi harga yang bolak-balik di sekitar target hanya menghasilkan satu notifikasi; harga tidak wajar, usang, atau tidak valid tidak memunculkan maupun mengakhiri alert target. Target mengikuti stock split. Menghapus lalu memantau lagi tidak mengulang notifikasi. `GET /v1/notifications` berhalaman dengan jumlah belum dibaca, dan `POST /v1/notifications/read` menandai satu per satu atau sampai yang terakhir dilihat. Penggabungan instrumen ikut memindahkan watchlist, dan `refresh_prices` mendahulukan saham yang dimiliki, lalu yang dipantau. Aturannya di `docs/watchlist.md`. Dicoba di API asli dengan database sementara; tiga belas kerusakan yang disengaja tertangkap test. | Migration 0016 belum diterapkan ke Supabase (koneksi masih ditolak). Target imbal hasil hanya dicatat karena belum ada sumber data yield. Harga tidak wajar yang sudah dikonfirmasi tetap tidak memicu alert sampai harga berikutnya. FE18: hitung keterjangkauan dari `minimumPurchase` dan budget investasi, dan ganti isi statis panel notifikasi (`components/app-shell/notifications.tsx`). BE39: teks push harus tanpa harga dan nama instrumen. |
| 2026-12-23 | FE17 | Tab Kinerja di Portofolio: grafik nilai dibanding setoran bersih untuk 1 bulan, 3 bulan, 6 bulan, 1 tahun, dan semua; return, untung/rugi, setoran bersih, penurunan terdalam, volatilitas, dan CAGR, masing-masing dengan satu kalimat penjelasan. Hari dengan harga tidak lengkap digambar putus-putus, ditandai di tooltip dan tabel, dan instrumen yang harganya kurang ditautkan ke halamannya. Setoran yang belum dicatat dijelaskan, begitu juga return dan untung/rugi yang berlawanan arah. Pergeseran alokasi membandingkan awal periode, sekarang, dan target tujuan. Komponen bersama `components/charts` (grafik, keterangan garis, label tanggal, tabel alternatif) kini juga dipakai grafik harga; tombol panah menggerakkan tooltip. Diuji dengan data kosong, satu titik, nilai negatif, dan periode tidak lengkap, serta di browser pada 360 px dan 1440 px dengan API asli. | Tab Pendapatan & biaya sudah lengkap sejak FE12, jadi tidak diubah. Grafik di Dashboard masih contoh sampai FE25. Belum dicoba dengan pembaca layar sungguhan. |
| 2026-12-23 | BE21 | Job `record_portfolio_values` menilai setiap hari sejak transaksi pertama dan menyimpannya di `holding_snapshots` beserta posisinya (migration 0015). Sidik jari per hari membuat pengisian mundur bisa diulang tanpa duplikat; transaksi, harga, atau aksi korporasi yang dikoreksi menambah versi baru dan versi lama tetap utuh. Kas minus boleh disimpan, dan `goal_id` NULL kini ikut dijaga unik (`NULLS NOT DISTINCT`). `GET /v1/portfolio/performance?period=1m\|3m\|6m\|1y\|all` mengembalikan deret nilai dan setoran bersih, return time-weighted, CAGR, volatilitas, max drawdown, dan cakupan harga. Setoran besar tidak terbaca sebagai untung, portofolio yang sempat kosong tidak membuat perhitungan gagal, dan di bawah satu tahun tidak ada yang disetahunkan. Ringkasan dan deret memakai satu fungsi penilaian; test acak membuktikan angkanya sama setiap hari. Rumusnya di `docs/performance.md`. | Migration 0015 belum diterapkan ke Supabase. Grafik dihitung langsung dari ledger supaya koreksi langsung terlihat; snapshot dipakai sebagai rujukan fakta (BE23) dan rekomendasi (BE28). Uang yang dibelanjakan tanpa setoran tercatat dianggap disetor hari itu dan jumlahnya ada di `assumedDeposits`; FE17 wajib menjelaskannya. Penghapusan akun (BE41) harus menangani tabel snapshot yang tidak bisa dihapus. |
| 2026-12-23 | BE50 | Kalau `EODHD_API_KEY` diisi, harga saham BEI diperbarui sendiri pukul 12.00 dan setelah 17.00 WIB. Kuota harian (bawaan 20, `EODHD_CALLS_PER_DAY`) dihitung dari database, jadi tetap benar setelah restart; saham yang dimiliki didahulukan, dan pukul 12.00 selalu menyisakan panggilan untuk harga penutupan. Tanggal harga berasal dari EODHD, `NA` tidak pernah menjadi 0, dan sumbernya selalu ditulis "tertunda 15–20 menit". Key tidak masuk log, pesan error, atau arsip. Ketentuan dan pembagian kuota ada di `docs/data-sources.md`. | Belum dicoba dengan key sungguhan, jadi harga asli dan jeda nyatanya belum diketahui; permintaan dengan key demo publik ditolak EODHD untuk saham BEI, dan penolakannya terbaca benar. Menunggu: `EODHD_API_KEY` dari akun gratis dan migration 0014 di Supabase. Hari libur bursa belum dikenali, jadi hari itu tetap memakai satu panggilan per saham. Penghalang rilis: paket ini hanya untuk pemakaian pribadi. Untuk BE22: dahulukan saham di watchlist setelah saham yang dimiliki (`refreshPrices`). |
| 2026-12-23 | BE20 | Job `refresh_prices` berjalan tiap jam dari 17.00 WIB pada hari kerja dan hanya menanyakan harga yang belum bertanggal hari ini. Tiap sumber punya batas waktu, percobaan ulang, dan jeda satu jam setelah tiga kegagalan berturut-turut; hitungannya dan arsip jawaban mentah ada di `data_fetches` (migration 0014). Harga otomatis yang tidak terbaca, tidak wajar, milik instrumen lain, atau berbeda dari sumber lain ditahan, sehingga harga valid tidak pernah tertimpa. `GET /v1/data-sources` menampilkan keadaan sumber, harga usang, dan harga yang ditahan. BI-Rate, inflasi, bunga deposito, dan bunga penjaminan LPS dicatat manual atau lewat CSV dengan riwayat versi (`/v1/indicators`). Cara menambah penyedia berlisensi ada di `docs/data-sources.md`. Dicoba juga di API asli dengan database sementara. | Penyedia harga otomatis pertama dipasang di BE50. Adapter BPS belum dibuat karena butuh akun dan kunci WebAPI yang hanya bisa didaftarkan pemilik; situs BI dan OJK tidak menyediakan jalur untuk program yang bisa dipastikan. Hari libur bursa belum dikenali. Halaman web untuk indikator dan sumber data belum ada. Menunggu: migration diterapkan ke Supabase. Untuk BE50: `data_fetches` bisa dipakai menghitung kuota harian. Untuk BE42 dan FE37: pakai `GET /v1/data-sources`. |
| 2026-12-23 | BE19 | Tabel `jobs` dan `job_attempts` (migration 0013) menyimpan pekerjaan di luar permintaan. Database yang memutuskan job mana yang boleh mulai, jadi pesan yang datang dua kali tidak berefek apa-apa. Job yang gagal dicoba ulang dengan jeda berlipat dan acak, lalu masuk dead letter; hanya kode error yang disimpan. `tick` tiap menit memulihkan job yang pekerjanya hilang, mengirim ulang pesan yang tidak sampai, dan memulai pekerjaan berkala satu kali per periode. Penghapusan data kedaluwarsa kini berjalan sebagai job. Driver `local` (timer dalam proses) menjadi bawaan; `qstash` dipilih lewat `JOB_DRIVER` dan endpoint-nya hanya menerima pesan bertanda tangan QStash untuk isi dan alamat itu. Batas permintaan juga bisa dibagi lewat REST API Upstash Redis. Dijelaskan di `docs/jobs.md`. Diuji dengan tiga koneksi ke PostgreSQL sungguhan, dan server asli memulihkan job macet saat dinyalakan. | Belum dicoba dengan akun Upstash. Menunggu: migration diterapkan ke Supabase dan kredensial Upstash. Untuk BE20 dan BE21: daftarkan job di `apps/api/src/jobs/definitions.ts`. Untuk BE42: tampilkan job `dead`. |
| 2026-12-23 | FE43 | Halaman instrumen punya bagian "Aksi korporasi": daftar aksi dengan rasio, tanggal, sumber, dan tanda "Belum berlaku" atau "Dibatalkan". Form hanya menawarkan jenis yang cocok untuk kelas asetnya, dan saham bonus diisi seperti pengumumannya ("setiap 10 mendapat 1"). Sebelum disimpan, form menampilkan unit dan biaya rata-rata sebelum dan sesudah aksi, dengan perhitungan yang sama dengan API. Pembatalan meminta konfirmasi, dan alasan penolakan API ditampilkan. Kepemilikan dan grafik harga berubah tanpa muat ulang. Dicek di browser dengan API asli dan database sementara pada 1440 px dan 360 px; tujuh kerusakan yang disengaja tertangkap test. | Pratinjau memakai kepemilikan tepat sebelum tanggal efektif; untuk tanggal yang belum tiba, kepemilikan sekarang. Belum ada pengingat kalau obligasi melewati tanggal jatuh tempo di data instrumennya tetapi aksinya belum dicatat; cocok untuk notifikasi di BE40. |
| 2026-12-23 | BE18 | Tabel `corporate_actions` yang tidak bisa diubah: stock split, reverse split, saham bonus, pembagian unit reksa dana, dan jatuh tempo obligasi. API daftar, tambah, dan batal di `/v1/instruments/:id/corporate-actions`. Unit dan biaya rata-rata menyesuaikan rasio, total modal tidak pernah berubah, dan pecahan sisa mengikuti aturan yang dipilih. Harga lama dibandingkan dalam unit yang sama (`adjustedUnitPrice`), harga aslinya tetap. Berlaku juga di pemeriksaan penjualan, impor CSV dan pembatalannya, dana tujuan, katalog, dan grafik harga. Obligasi yang jatuh tempo dinilai sebesar pokoknya sampai pencairannya dicatat. Aturannya di `docs/corporate-actions.md`. Property test: modal tetap untuk 400 kombinasi acak, dan return di tanggal split sama dengan gerak harganya. 17 kerusakan yang disengaja tertangkap test. | `[~]` karena migration `0012_corporate_actions` belum diterapkan ke Supabase. Belum ada task untuk halaman pencatatannya, jadi FE43 ditambahkan. Tidak ada hasil turunan yang disimpan saat ini; BE21 harus menghitung ulang snapshot sejak tanggal efektif kalau aksi ditambah atau dibatalkan. Penggabungan instrumen ditolak kalau aksinya berbeda. Aturan pembulatan dan jatuh tempo belum ditinjau ahli keuangan. |
| 2026-12-23 | FE16 | Halaman `/explore/[id]` menampilkan harga terakhir dengan sumber dan umurnya, grafik riwayat (Recharts) dengan tabel alternatif, posisi yang dimiliki, serta profil, pembelian, biaya, likuiditas, dan sumber data. Data obligasi hanya muncul untuk obligasi, biaya pengelolaan hanya untuk reksa dana. Form harga mewajibkan tanggal dan sumber; harga yang tidak wajar baru tersimpan setelah dikonfirmasi, dan nilai portofolio ikut berubah tanpa muat ulang. Impor CSV harga ada di `/explore/import` (banyak instrumen) atau dari halaman instrumen (satu instrumen), memakai komponen FE14. Pencarian dan panel Portofolio menuju halaman ini. Dicek di browser dengan API asli dan database sementara pada 1440 px dan 360 px; tujuh kerusakan yang disengaja tertangkap test. | Recharts ditambahkan dan dimuat hanya saat grafik tampil. Gambar grafiknya sendiri hanya dicek di browser karena jsdom tidak punya ukuran. Menu gabung instrumen (API BE16) belum punya tampilan. Impor harga tidak bisa dibatalkan sekaligus; koreksinya per tanggal. |
| 2026-12-23 | FE15 | Halaman `/explore` memakai katalog asli: pencarian, filter (kelas aset, minimum, risiko, jangka waktu, harga, kelengkapan data, status), urutan, dan "Muat berikutnya". Filter tersimpan di URL dan terbuka sebagai panel bawah di HP. Tiap instrumen menampilkan minimum pembelian, harga terakhir, tanggal, sumber, dan statusnya; yang tidak diketahui ditulis "Belum diketahui". Minimum di atas budget bulanan ditandai beserta selisihnya. Form tambah dan lengkapi instrumen mewajibkan sumber dan tanggal pemeriksaan begitu ada data yang diisi, dan hanya mengirim yang berubah. Dicek di browser dengan API asli dan database sementara pada 1440 px dan 360 px; delapan kerusakan yang disengaja tertangkap test. | Kerangka "memuat" lama terlalu lebar dan membuat HP memperbesar halaman; sudah dibetulkan untuk semua halaman. Belum ada filter menurut biaya, likuiditas, dan penerbit: API hanya punya filter penerbit, dan pencarian sudah mencakup nama penerbit. |
| 2026-12-23 | BE17 | Paket baru `packages/data-adapters` dengan antarmuka `PriceProvider`, penyedia manual dan CSV, serta satu test kontrak untuk keduanya. API mencatat harga (`POST /v1/market-snapshots`), mengimpor CSV harga (`/v1/imports/prices/preview` dan `/commit`), dan menampilkan riwayatnya (`GET /v1/instruments/:id/prices`). Koreksi menjadi versi baru; harga lama tidak berubah. Harga tidak wajar disimpan hanya setelah dikonfirmasi (kode `CONFIRMATION_REQUIRED`). Kedaluwarsa dihitung saat dibaca, per kelas aset, dan bisa diatur lewat `PRICE_MAX_AGE_DAYS`. Aturannya di `docs/prices.md`. | `[~]` karena migration `0011_price_versions` belum diterapkan ke Supabase. Harga berumur lebih dari batasnya sekarang tampil `stale` di Portofolio; sebelumnya selalu `valid`. Pratinjau CSV harga tidak disimpan di server, jadi commit mengirim file yang sama lagi. Impor harga tidak bisa ditarik sekaligus. Hari libur bursa belum dikenali. BE20 dan BE50: penyedia otomatis perlu jalur di `PriceService` untuk menyimpan harga mencurigakan tanpa konfirmasi (status `invalid` atau `warning`), karena tidak ada orang yang menekan tombol. BE18: split masih terbaca sebagai perubahan tidak wajar. Batas perubahan dan umur harga keputusan saya, belum ditinjau ahli keuangan. |
| 2026-12-23 | BE16 | Katalog instrumen (`GET/POST /v1/instruments`, `GET/PATCH /v1/instruments/:id`, `POST /v1/instruments/:id/merge`), migration `0010_instrument_catalog`, aturan data wajib di domain, dan [instruments.md](docs/instruments.md). Data tanpa sumber dan tanggal pemeriksaan dianggap tidak diketahui, juga pada baris lama yang berisi minimum 0. 16 test baru di PostgreSQL lokal; delapan kerusakan yang disengaja tertangkap. | Migration 0010 belum diterapkan ke Supabase. `market_snapshots` mendapat kolom `unit_price`; BE17 wajib mengisinya karena ringkasan portofolio hanya membaca kolom itu. Katalog dipakai bersama semua akun: siapa pun yang masuk bisa mengubahnya, jadi perlu pembatasan sebelum ada akun kedua. FE15 memakai `metadata.missing` untuk menandai data kosong; menu gabung instrumen belum punya tampilan dan cocok ditaruh di FE16. |
| 2026-12-23 | FE14 | Halaman `/portfolio/import` (tombol "Impor CSV" di Portofolio) menjalankan impor dalam empat langkah: pilih file, cocokkan kolom, periksa hasil, dan selesai. Alur yang sama dipasang di langkah portofolio onboarding. Format tanggal selalu dipilih sendiri; format per sumber bisa disimpan, dipakai lagi, dan dihapus. Kolom yang kurang atau bentrok langsung terlihat sebelum file dikirim. Di pemeriksaan, baris siap tercentang, dugaan duplikat tidak, dan baris bermasalah menuliskan alasannya serta bisa diunduh dengan kolom "Alasan". Riwayat impor bisa dibatalkan seluruhnya; kalau ditolak, transaksi yang menghalangi disebutkan. Dicek di browser dengan API asli dan database sementara memakai template 24 baris (20 siap, 1 duplikat, 3 bermasalah) pada 360 dan 1440 px: kas dan kepemilikan sesuai hitungan manual, pembatalan ditolak selama unitnya sudah dijual, lalu berhasil. | Belum dicoba di HP sungguhan, dengan pembaca layar, atau dengan file asli dari sekuritas. Nomor baris menghitung baris `sep=;` dari Excel, jadi bisa lebih satu dari nomor yang tampil di Excel. Sel angka di tabel lebar tidak lagi terpotong di tengah (juga berlaku untuk Kepemilikan dan Transaksi). |
| 2026-12-23 | BE15 | `POST /v1/imports/transactions/commit` menyimpan baris pratinjau seluruhnya atau tidak sama sekali, setelah memeriksanya lagi terhadap ledger terkini dalam satu transaksi database yang terkunci. Satu batch hanya tersimpan sekali, juga saat dua permintaan datang bersamaan atau memakai kunci lain. Pengguna memilih baris yang dilewati (`skipRows`) dan duplikat yang tetap dimasukkan (`includeDuplicates`). `POST /v1/imports/:id/rollback` membatalkan semua transaksi batch; ditolak dengan daftar penyebab kalau ada yang sudah dikoreksi (`corrected`) atau penjualan lain memakai unitnya (`needed_later`). `GET /v1/imports` memberi riwayat. Penyimpanan bersamaan diuji dengan dua koneksi ke PostgreSQL 17. | Memakai migration `0009` dari BE14, yang belum diterapkan ke Supabase. Transaksi yang dibatalkan tetap tersimpan sebagai entri batal. Instrumen baru dari impor tidak ikut dihapus saat dibatalkan. Transaksi impor yang sudah dibatalkan satu per satu tidak menghalangi pembatalan impor. `errors` paling banyak menyebut 100 baris. |
| 2026-12-23 | BE14 | `POST /v1/imports/transactions/preview` memeriksa file CSV (paling besar 2 MB dan 5.000 baris) tanpa menulis ke ledger maupun katalog instrumen. Hasilnya batch dengan jumlah baris valid, duplikat, dan bermasalah; isinya dibaca per halaman lewat `GET /v1/imports/:id/rows`. Aturan membaca file, mencocokkan instrumen, mencari duplikat, dan memeriksa urutan unit ada di `packages/domain/src/imports` dan dijelaskan di `docs/import.md`. Template kosong ada di `GET /v1/imports/transactions/template`, dan format per sumber tersimpan lewat `/v1/imports/mappings`. Pratinjau hilang setelah 24 jam. Migration `0009_transaction_imports` belum diterapkan ke Supabase. | Isi permintaan yang terlalu besar kini dijawab 413 `PAYLOAD_TOO_LARGE`; dulu 500. Isi asli file tidak disimpan, jadi FE14 menggabungkan alasan dari API dengan file di browser. Tanggal tanpa jam dianggap pukul 00.00 WIB. Tautan ke tujuan belum bisa diimpor. Saham bonus dengan harga nol belum bisa diimpor karena nominalnya nol. |
| 2026-12-23 | FE13 | Riwayat transaksi dimuat 25 per halaman dengan "Muat berikutnya", dan bisa disaring menurut jenis, instrumen, tujuan, tanggal, status, dan isi catatan; semuanya tersimpan di alamat. Tiap transaksi punya panel baca-saja dengan jejak perubahannya, dan koreksi atau pembatalan dimulai dari sana. Formulir transaksi dibuat ulang dengan React Hook Form dan Zod: label mengikuti jenis transaksi ("NAB per unit" untuk reksa dana), dan nilai ketiga dari unit, harga, dan nominal terisi sendiri lalu ditandai sebagai hasil hitungan (`calculateTradeFigure` di `packages/domain`). Nilai yang diketik tidak pernah ditimpa. Kalau ketiganya tidak cocok, formulir menawarkan nominal yang benar. Instrumen dicari dulu di katalog; nama yang mirip ditawarkan, dan nama atau kode yang sama ditolak sebagai instrumen baru. Transaksi bisa ditautkan ke tujuan. Dicek di browser dengan API asli dan database sementara pada 360 dan 1440 px. | Diperbaiki sekalian: dua klik Simpan yang serentak bisa mengirim dua permintaan (server tetap menyimpan satu karena kuncinya sama). Waktu yang belum terjadi kini ditolak di formulir; API sendiri masih menerimanya. Isian biaya dan pajak hanya tampil untuk transaksi yang punya instrumen, karena pada setoran, penarikan, biaya, dan pajak terpisah isian itu tidak berpengaruh ke kas. `MoneyInput` kini dibangun di atas `DecimalInput` untuk angka dengan lebih banyak desimal. Tempelan seperti "1.523" pada unit atau NAB tidak ditebak artinya. `portfolio.module.css` dihapus. |
| 2026-12-23 | FE12 | Halaman Portofolio dipecah menjadi tab Kepemilikan, Transaksi, serta Pendapatan & biaya; tab yang terbuka tersimpan di alamat (`?tab=`). Kepemilikan bisa diurutkan (nilai, laba/rugi, nama) dan disaring menurut kelas aset; urutannya membandingkan angka desimal utuh, bukan teks atau pecahan biner. Di bawah 1040 px tabelnya menjadi kartu (`components/data/stacked-table.tsx`). Tiap instrumen punya panel rincian: unit, modal, biaya rata-rata, nilai, laba/rugi, pendapatan, biaya, pajak, serta sumber, tanggal, dan usia harganya. Alokasi ditampilkan di samping target gabungan tujuan aktif dengan selisih dalam poin persentase dan Rupiah. Tab pendapatan punya baris "Tanpa instrumen" supaya jumlahnya cocok dengan total. Kotak "Alokasi masih dalam batas · Drift tertinggi 3,2%" di Dashboard yang berisi angka contoh diganti selisih terbesar yang nyata, tanpa batas yang tidak ada dasarnya. API menambah `priceSource` di tiap kepemilikan, dan `priceAsOf` kini selalu waktu harga yang dipakai, termasuk saat memakai harga transaksi. Tidak ada migration baru. Dicek di browser dengan API asli dan database sementara pada 360, 768, dan 1440 px tanpa overflow horizontal. | Tab Kinerja sengaja tidak ditampilkan: riwayat nilai baru ada setelah BE21, lalu FE17 menambah grafiknya. Harga yang `valid` hanya diberi tanggal dan usia, tidak disebut "Terkini", karena batas harga kedaluwarsa belum ditentukan. Daftar dan dialog transaksi belum diubah isinya; teksnya masih banyak yang 8–11 px dan dirapikan di FE13. Belum dicoba di HP sungguhan atau dengan pembaca layar. |
| 2026-12-23 | BE13 | `GET /v1/portfolio/transactions` kini berhalaman dengan cursor (waktu transaksi, lalu ID) dan bisa disaring menurut tipe, instrumen, tujuan, rentang tanggal WIB, status batal, dan isi catatan. `GET /v1/portfolio/transactions/:id` menyertakan jejak audit ringkas (dicatat, dikoreksi, dibatalkan). Ringkasan menambah pendapatan, biaya, dan pajak (total dan per instrumen), `cashIncomplete`, selisih terhadap target alokasi, dan `asOf`. Portofolio, Dashboard, dan onboarding menampilkan peringatan kalau ada setoran yang belum dicatat, juga saat saldo sekarang sudah positif lagi. Aturan hitungnya ada di `docs/portfolio.md`. Tidak ada migration baru. Dicek di API asli dengan database sementara dan di browser pada 1440 px dan 360 px. | Diperbaiki sekalian: beli lalu jual di waktu yang sama dulu tersimpan, tetapi ringkasannya kemudian gagal (500); sekarang pembelian di waktu yang sama dihitung lebih dulu. `includeVoided` diganti `status=active\|voided\|all`. Target gabungan ditimbang menurut nominal target tujuan aktif; ini keputusan produk dan belum ditinjau ahli keuangan. FE12: tampilkan `incomeAndCosts` dan `allocationDrift`, dan ganti kotak drift contoh di Dashboard. FE13: web masih memuat satu halaman (100 entri, ditulis "terbaru" kalau masih ada lagi), jadi tombol muat berikutnya, filter, dan detail dibuat di sana. Biaya dan pajak pada setoran atau penarikan kas tidak mengubah kas, jadi sebaiknya isian itu disembunyikan di FE13. |
| 2026-12-23 | FE11 | Halaman `/goals` memakai data nyata: progres, kontribusi yang dibutuhkan, tenggat, dan peringatan tiap tujuan, ditambah total tujuan aktif dibanding budget investasi. Tambah, ubah, jeda, aktifkan lagi, tandai selesai, arsipkan, dan pulihkan berjalan lewat dialog dan menu. Bila tujuan sudah diubah dari tempat lain, formulir menampilkan apa yang berbeda dan bisa mengambil versi terbaru tanpa menghilangkan isian diam-diam; ini juga berlaku di onboarding. Setelah gagal disimpan, formulir menggulir ke pesannya, karena Enter bisa ditekan dari isian paling atas. Simulasi (`features/goals/goal-simulation.tsx`) menggeser kontribusi, tanggal, dan asumsi hasil, lalu menampilkannya di samping rencana sekarang dengan asumsi yang selalu terlihat; hitungannya dari API dan tidak menyimpan apa pun. "Riwayat kontribusi" membuka Portofolio dengan transaksi tujuan itu saja, lewat parameter baru `goalId` di `GET /v1/portfolio/transactions`. Dicek di browser dengan API asli dan database sementara, pada ukuran desktop dan 360 px. | Diperbaiki sekalian: koreksi transaksi dari web dulu melepas tautan ke tujuannya. `POST /v1/goals/:id/projection` kini dihitung sebagai baca di rate limit, karena tidak menyimpan apa pun. `Toaster` kini terpasang di layout produk, di atas navigasi bawah pada layar kecil; pakai `toast` dari `components/ui/toast`. Temuan: formulir panjang lain yang memakai `StepActions`, seperti langkah kondisi keuangan, belum menggulir ke pesan gagalnya. BE13: pertahankan filter `goalId` saat menambah halaman; sekarang paling banyak 100 transaksi terbaru. FE13: transaksi baru belum bisa ditautkan ke tujuan dari web, jadi riwayatnya masih kosong untuk transaksi yang dicatat di web; hapus keterangannya di `features/goals/goals.tsx` dan `features/portfolio/portfolio.tsx` setelah bisa. Total dana dan kontribusi hanya menghitung tujuan aktif. Belum dicoba di HP sungguhan atau dengan pembaca layar. |
| 2026-12-23 | FE10 | Onboarding bisa diselesaikan di web. Langkah 4 mencatat satu atau lebih tujuan lewat `/v1/goals`, dengan saran target alokasi dari `suggestTargetAllocation` (`packages/domain/src/goals`) menurut sisa waktu, batas risiko, dan kebutuhan likuiditas; tabelnya di [docs/goals.md](docs/goals.md) dan dicocokkan dengan kode oleh test. Saran berhenti mengikuti begitu porsinya diubah sendiri, dan tidak ada saran bila profil risiko tidak dapat dimuat. Langkah 5 memakai dialog transaksi yang sama dengan halaman Portofolio, atau dilewati. Langkah 6 menampilkan semua jawaban dengan tautan ubah dan baru bisa diselesaikan setelah semuanya termuat. Test alur lengkap dari persetujuan sampai Dashboard ada di `confirmation-step.test.tsx`. Dicek di browser dengan API asli dan database sementara, pada ukuran desktop dan 360 px. | Tabel saran alokasi adalah keputusan produk, belum ditinjau ahli keuangan. FE11: pakai `GoalForm` dan `GoalCard` (`features/goals`); jeda, aktifkan, dan arsip belum ada di web, dan tujuan yang diarsipkan aktif lagi bila disimpan dari onboarding. FE12: dialog transaksi kini di `features/portfolio/transaction-dialog.tsx`; fokus kembali ke tombol pembukanya saat ditutup. FE13: transaksi belum bisa ditautkan ke tujuan dari web. FE14: tempat impor ada di `portfolio-step.tsx`, sekarang hanya teks. Nama kelas aset di dialog Portofolio diseragamkan dengan API ("Obligasi negara", "Reksa dana pasar uang"). Batas tunggu elemen di test web dinaikkan menjadi 5 detik karena CI melewati batas bawaan 1 detik. Belum dicoba di HP sungguhan atau dengan pembaca layar. |
| 2026-12-22 | FE09 | Langkah 3 onboarding memakai kuesioner dari `/v1/risk-assessments`: satu dimensi per layar, tanpa jawaban yang terpilih sendiri. Jawaban yang kurang memindahkan fokus ke pertanyaan kosong pertama. Contoh rugi dalam Rupiah memakai budget investasi setahun, atau Rp1.000.000 bila budget belum ada. Hasilnya menampilkan lima skor terpisah, batas risiko, dan alasan nilai terendah yang dipakai, persis seperti jawaban server. Jawaban bisa diubah; versi baru hanya dibuat bila ada yang berubah atau penilaian perlu diulang. Penilaian dari tempat lain tidak tertimpa tanpa pemberitahuan. Dicek di browser dengan API asli dan database sementara, pada ukuran desktop dan 360 px. | FE35: pakai `RiskProfile` (`features/risk-profile/risk-profile.tsx`) untuk penilaian ulang; halaman menyimpan `answers`, dan tanpa `onContinue` tombol "Lanjutkan" tidak tampil. FE10: ganti `UpcomingStep` untuk `goals`, `portfolio`, dan `confirmation`; `StepActions` kini di `components/ui`, dan `useIdempotencyKey` serta `nullWhenMissing` siap dipakai. Jawaban yang belum dikirim bertahan saat pindah langkah, tetapi hilang bila halaman dimuat ulang atau "Lanjut nanti" ditekan. Riwayat penilaian baru tampil di FE35. Belum dicoba di HP sungguhan atau dengan pembaca layar. |
| 2026-12-22 | FE08 | Langkah 2 onboarding menyimpan kondisi keuangan lewat `/v1/profile/financial-baselines`, dengan bantuan di tiap isian dan ringkasan langsung: sisa kas, bulan yang tertutup dana darurat, target, dan peringatan budget. Isian kosong tidak dianggap 0. Data tersimpan ditampilkan lagi, dan versi baru hanya dibuat bila ada yang berubah. Error dari API muncul di isiannya. Versi yang diubah dari tempat lain tidak tertimpa tanpa pemberitahuan. Input Rupiah (`components/ui/money-input.tsx`) memisahkan ribuan saat mengetik, menjaga posisi kursor, dan membaca tempelan seperti "Rp2.200.000" atau "2,200,000.50"; teks yang tidak jelas seperti "2,2 juta" ditolak dengan pesan. Dicek di browser dengan API asli dan database sementara. | Titik yang diketik selalu dianggap pemisah ribuan; sen memakai koma. FE09, FE10, dan FE13: pakai `Field`, `MoneyInput`, dan `fieldErrorsOf` (`lib/api/errors.ts`). FE09: ganti `UpcomingStep` untuk `risk_profile`; budget untuk contoh rugi ada di `useFinancialBaseline`. BE24 dan BE26: `liquidityNeed` belum dipakai perhitungan mana pun, padahal formulir menjelaskannya sebagai uang yang akan terpakai dalam waktu dekat; kurangkan dari kas yang bisa diinvestasikan. Riwayat versi baru tampil di FE35. Isian yang belum disimpan bertahan saat pindah langkah, tetapi hilang bila halaman dimuat ulang. Belum dicoba di HP sungguhan atau dengan pembaca layar. |
| 2026-12-22 | FE07 | `/onboarding` mengikuti `/v1/onboarding`: melanjutkan dari langkah terakhir, mengunci langkah yang belum boleh dibuka, memindahkan fokus ke judul, dan mengumumkan langkahnya. Privacy notice dan disclaimer tampil lengkap dari `docs/legal` (ditanam saat build), keduanya wajib, tidak ada kotak yang tercentang otomatis, dan persetujuan ditolak bila halaman menampilkan versi lama. Izin AI opsional dan terpisah. Pengguna yang belum pernah memulai diarahkan ke onboarding; yang sudah memulai tetap bisa membuka semua halaman dan melihat pengingat di Dashboard; yang sudah selesai diarahkan ke Dashboard. Dicek di browser dengan API asli dan database sementara. | Langkah 2–6 menampilkan "Formulir langkah ini belum tersedia" sampai FE08–FE10 selesai, jadi onboarding belum bisa diselesaikan lewat halaman web. Untuk mengisi sebuah langkah, ganti `UpcomingStep` di `features/onboarding/onboarding.tsx`. Setelah onboarding selesai, izin AI baru bisa dicabut lewat halaman web di FE36. BE31: ID provider di `apps/web/lib/ai-provider.ts` (`openai`) harus sama dengan registry, lalu ambil dari API. BE33: hapus kalimat "Fitur AI belum tersedia" di langkah persetujuan. BE47: build web membaca `docs/legal`, jadi folder itu harus ikut di Vercel. Komponen yang memakai query yang juga dimuat layout harus memakai `useHydrated` supaya tidak gagal hydration. Belum dicoba di HP sungguhan atau dengan pembaca layar. |
| 2026-12-22 | BE12 | `GET/POST /v1/consents` (riwayat yang tidak bisa diubah, izin AI per provider), `GET/PUT /v1/settings` dengan ETag, dan `GET/PATCH /v1/onboarding` yang melanjutkan dari langkah terakhir. Mencabut izin AI langsung memblokir pemakaian lewat `assertAiProcessingAllowed` (403 `CONSENT_REQUIRED`); izin turunannya ikut dicabut dan tidak hidup lagi sendiri. `findMissingFields` mengembalikan data profil yang kurang. Privacy notice dan disclaimer versi 1 ada di [docs/legal](docs/legal); test mengunci teksnya, jadi perubahan teks wajib memakai versi baru. Arti dan nilai bawaan preferensi ada di [docs/settings.md](docs/settings.md). | Migration `0008_consents_settings_onboarding` belum diterapkan karena Supabase belum bisa dihubungi. Teks hukum belum ditinjau ahli hukum, dan nilai bawaan belum ditinjau ahli keuangan. Preferensi baru disimpan; belum ada fitur yang memakainya. BE24: terapkan batas porsi seperti di `docs/settings.md`. BE29: blokir rekomendasi nominal selama `findMissingFields` tidak kosong. BE31/BE33: kirim data hanya sesuai privacy notice dan panggil `assertAiProcessingAllowed` tepat sebelum memanggil model. BE40/BE41: privacy notice menyebut ekspor dan hapus akun belum tersedia, jadi perlu versi 2. BE49: ID provider harus membedakan penerima data, misalnya OpenRouter dan DeepSeek tidak boleh memakai satu ID. FE07: ambil teksnya dari `docs/legal` sesuai `documentVersions`. Batas waktu test web dinaikkan ke 20 detik karena satu test keyboard melewati 5 detik saat komputer sibuk. |
| 2026-12-22 | BE11 | CRUD `/v1/goals` dengan ETag, filter status, dan arsip (`DELETE` mengarsipkan; `PUT` memulihkan), serta `POST /v1/goals/:id/projection` yang tidak menyimpan apa pun. Dana terkumpul = kas tujuan + modal unit yang masih dimiliki, sehingga setoran dan pembelian tidak dihitung dua kali. Kontribusi per bulan dihitung tanpa floating point pada asumsi 0%; simulasi menerima asumsi 0–20% yang selalu ikut ditampilkan. Peringatan bila alokasi tidak cocok dengan sisa waktu atau batas risiko. Aturannya ada di [docs/goals.md](docs/goals.md) dan dicocokkan dengan kode oleh test. Celah lama ditutup: transaksi kini hanya bisa ditautkan ke tujuan milik sendiri yang tidak diarsipkan; sebelumnya kepemilikannya tidak diperiksa. | Migration `0007_goal_versions` belum diterapkan karena Supabase belum bisa dihubungi. Naik turun harga belum masuk ke dana terkumpul sampai unit dijual. Tingkat risiko dan jangka waktu minimum per kelas aset adalah keputusan produk yang belum ditinjau ahli keuangan. Kebutuhan likuiditas disimpan, tetapi belum dibandingkan dengan alokasi. BE24: tawarkan hanya tujuan `status=active`. Form transaksi di web belum punya pilihan tujuan. PR Dependabot 3, 4, 5, dan 6 digabung bersama task ini; `postgres` 4 (PR 2) menunggu dicoba ke Supabase. |
| 2026-12-22 | BE10 | Kuesioner berversi (14 pertanyaan, 5 dimensi) di `packages/domain/src/profile`; bobot, nilai jawaban, dan ambangnya ada di [docs/risk-profile.md](docs/risk-profile.md) dan dicocokkan dengan kode oleh test. `GET /v1/risk-assessments/questionnaire`, `POST`, `GET .../current`, dan histori di `/v1/risk-assessments`. Batas risiko = nilai terendah capacity dan willingness, diuji pada seluruh 16.384 kombinasi jawaban kedua dimensi itu. Skor dari client diabaikan. Jawaban kurang atau tidak dikenal ditolak di `body.answers.<id pertanyaan>`. Penilaian ulang ditandai bila usia lebih dari 12 bulan, atau pemasukan/pengeluaran berubah 25%, utang berubah 25% pemasukan setahun, atau dana darurat berkurang 25%. | Migration `0006_risk_assessment_versions` belum diterapkan karena Supabase belum bisa dihubungi. Pertanyaan, bobot, dan ambang adalah keputusan produk Iuno yang belum ditinjau ahli keuangan. FE09: kuesioner tidak mengirim nilai jawaban; `lossPercent` pada `largest_loss` untuk contoh kerugian dalam Rupiah. Ikut diperbaiki: menutup koneksi menunggu tanpa batas saat database berhenti menjawab, sehingga API bisa macet saat dimatikan (kini paling lama 5 detik), dan pembersihan server PostgreSQL sementara untuk test yang kadang gagal di Windows. BE24: toleransi rugi, pengetahuan, dan horizon belum ikut membatasi apa pun; pakai `maxInstrumentRiskLevel` dari hasil dan putuskan pemakaian ketiganya di sana. |
| 2026-12-22 | BE09 | `POST`, `GET`, dan `GET .../current` di `/v1/profile/financial-baselines`. Versi baru menutup versi lama dalam satu transaksi berkunci per pengguna. Database juga menolak perubahan isi versi lama dan dua versi terbuka sekaligus. Tanggal berlaku harus setelah versi sebelumnya dan tidak di masa depan; bila tidak dikirim, dipakai waktu server. Target dana darurat bawaan 3 × pengeluaran ditandai `emergencyFundTargetIsDefault`. Budget di atas sisa kas menghasilkan peringatan. `findEffective(at, knownAt)` mencari versi yang berlaku pada suatu waktu, termasuk hanya dari yang sudah tercatat saat itu, untuk BE28. | Migration `0005_financial_baseline_versions` belum diterapkan ke Supabase. Untuk FE08: jangan kirim `effectiveFrom` bila pengguna memilih hari ini, agar koreksi di hari yang sama tidak ditolak. |
| 2026-12-22 | FE06 | Sidebar menampilkan nama, inisial, dan email dari sesi, serta status layanan dari `GET /v1/ready` yang dicek tiap menit. Status itu hanya menyatakan API dan database menjawab, bukan kesegaran data pasar. Pengaturan, Kesehatan sistem, dan Keluar pindah ke menu profil. Pencarian (`cmdk`, Ctrl+K atau ⌘K) menemukan halaman, instrumen, dan tindakan catat transaksi; instrumen membuka posisinya di Portofolio sampai FE16 membuat halaman detail. Panel notifikasi kosong dan tanpa tanda belum dibaca sampai FE34. `/portfolio?add=transaction` membuka dialog, juga saat halamannya sudah terbuka, lalu query dihapus. Drawer mobile memakai Radix: fokus terkunci, Escape menutup, fokus kembali. Halaman yang masih memakai `ModulePage` kini diberi label "Contoh tampilan". `color-scheme: dark` membuat scrollbar dan kontrol bawaan browser ikut gelap. | Sapaan "Selamat malam, Rafael" dan tanggal 3 Agustus di Dashboard masih contoh (FE25). Halaman Assistant dan detail rekomendasi juga masih berisi contoh tanpa label. Judul tab beberapa halaman masih "Portofolio · Iuno · Iuno". |
| 2026-12-22 | FE05 | Halaman `/login` untuk membuat akun pertama dan masuk: password, passkey, Google, dan kode TOTP atau kode cadangan. Next.js meneruskan `/api/auth` dan `/api/v1` ke API (`IUNO_API_URL`), jadi cookie first-party dan tidak ada token yang terbaca di browser. `proxy.ts` mengarahkan pengunjung tanpa cookie ke login; halaman produk baru wajib masuk `matcher`, dan test gagal bila terlewat. Sesi yang habis mengarahkan ke login satu kali, lalu kembali ke halaman asal; tujuan ke situs luar diganti `/dashboard`. `GET /v1/sign-in-options` (publik) memberi tahu cara masuk yang tersedia. Default `BETTER_AUTH_URL` kini alamat web. Tombol "Keluar" ada di sidebar sampai FE06 memindahkannya ke menu profil. Dicoba di browser dengan API asli dan PostgreSQL sementara: buat akun, muat ulang, keluar, masuk, sesi habis, TOTP, dan kode cadangan. | Tombol passkey dan Google belum dicoba di browser sungguhan; mendaftarkan passkey dan mengaktifkan TOTP menunggu FE35. Halaman yang sedang terbuka baru menyadari sesi habis saat memuat data lagi, paling cepat 1 menit setelah pengecekan terakhir. Belum dicoba di Safari atau HP. |
| 2026-12-22 | BE08 | Semua `/v1` selain metadata, health, dan ready menolak permintaan tanpa sesi, termasuk route yang belum dibuat. Test menelusuri semua route terdaftar; route publik baru harus didaftarkan di `access.test.ts`. Data diambil per request dari user pada sesi; `IUNO_OWNER_IDENTITY_PROVIDER` dan `IUNO_OWNER_SUBJECT` hanya dipakai saat login pertama untuk mengambil alih ledger lama. Perubahan wajib datang dari origin yang diizinkan. Batas per 15 menit: baca 1.000, mutasi 200, auth 30, AI 20; `RATE_LIMIT_MAX` tidak dipakai lagi. `REDIS_URL` opsional; bila Redis mati, data tetap bisa dibuka tetapi login dan AI ditolak. API tidak lagi berhenti saat database mati ketika dinyalakan (temuan BE04). `requireRecentAuth` meminta login ulang setelah 10 menit. | Halaman web belum bisa menampilkan ledger sampai FE05 membuat login. Setelah proxy FE05, API melihat alamat server web, jadi pakai `TRUST_PROXY=loopback` di lokal. `requireRecentAuth` dan kelas AI belum dipakai route mana pun: pasang di ekspor/hapus akun dan BE33. Redis lokal diuji dengan tiruan; CI memakai Redis 8 sungguhan setelah di-push. |
| 2026-12-22 | BE07 | Better Auth di `/api/auth`: email + password, passkey, TOTP, dan Google bila kredensialnya ada. Hanya `IUNO_OWNER_EMAIL` yang bisa punya akun, dan pendaftaran tertutup setelah akun dibuat. Login pertama mengaitkan akun ke ledger lama lewat kolom `users.auth_user_id`. Sesi dapat didaftar dan dicabut. `pnpm auth:reset-password` mengganti password dan mengeluarkan semua perangkat. Dicoba dengan API asli di PostgreSQL 17 sementara; passkey dan Google diuji dengan tiruan. Vitest dan Vite dinaikkan karena versi lamanya rentan dan ikut terbaca di audit produksi. | Migration `0004_auth_accounts` belum diterapkan dan `IUNO_OWNER_EMAIL` belum diisi. Pendaftaran pertama tidak memverifikasi kepemilikan email, jadi buat akun sebelum API dibuka. Endpoint portofolio masih terbuka tanpa login (BE08). Pembatas tebakan password disimpan per proses, belum cukup untuk beberapa instance (BE08). Setelah proxy FE05, `BETTER_AUTH_URL` harus menjadi origin web. Passkey belum dicoba di perangkat sungguhan. |
| 2026-12-22 | FE04 | Client bertipe per domain di `apps/web/lib/api` dan hook TanStack Query di `lib/queries`; `lib/iuno-api.ts` dihapus. Setiap respons divalidasi dengan Zod, permintaan dibatasi 15 detik, dan pesan error berbahasa Indonesia. Key pembatalan kini juga tetap sama saat diulang. Dashboard tidak lagi menampilkan nilai, kas, alokasi, atau kepemilikan contoh; bagian yang menunggu FE25 diberi label "Contoh". `/v1/instruments` ditambahkan ke kontrak dan OpenAPI. Alur catat, tolak, dan koreksi dicoba di browser dengan API asli dan database sementara. | Sidebar tetap menulis "Data tersinkron" saat API mati (FE06). Daftar transaksi hanya memuat 100 entri terbaru. Belum ada endpoint yang memakai cursor, jadi helper-nya baru diuji lewat unit test. Zustand tidak dipasang karena belum ada state UI lintas komponen. |
| 2026-12-22 | FE03 | Formatter di `apps/web/lib/format.ts` (string desimal tanpa `Number`, waktu selalu WIB) dan komponen di `components/data` serta `components/states`. Portofolio dan Dashboard memakainya; `formatRupiah` dihapus. Form transaksi kini mengisi dan membaca waktu dalam WIB. Halaman loading, error, dan 404 dicek di browser pada 390 dan 1440 px. | API belum menilai umur harga, jadi harga valid hanya menampilkan tanggal, bukan status terkini. `StatusBadge`, `Confidence`, dan `SourceFreshness` belum dipakai halaman mana pun. Judul tab tertulis "Portofolio · Iuno · Iuno". Kolom "Hari ini" di Dashboard berisi laba rugi total, bukan harian. Grafik Dashboard masih contoh walau ledger tersambung. |
| 2026-12-22 | FE02 | 35 test web dengan Vitest, Testing Library, axe, dan MSW, ikut `pnpm check` bersama pemeriksaan tipe web. API tiruan di `apps/web/test` divalidasi ke `@iuno/contracts` dan punya delapan skenario. Sepuluh kerusakan yang sengaja dibuat semuanya tertangkap. Kontrak mendapat kode `AUTHENTICATION_REQUIRED` (401) yang baru dipakai API mulai BE08. | Pesan error dari API masih tampil dalam bahasa Inggris (FE04). Halaman Portofolio dan detail rekomendasi punya `<main>` di dalam `<main>`; perbaiki saat halamannya dikerjakan. jsdom tidak menguji tampilan, Escape, dan jebakan fokus dialog; itu tetap perlu browser. MSW 2 dan jest-dom 7 ditahan sampai Vitest naik ke versi 5. |
| 2026-12-22 | FE01 | Token desain di `apps/web/app/globals.css`, enam breakpoint bersama, dan 16 komponen dasar di `apps/web/components/ui` (shadcn/ui di atas Radix). Pada 390 dan 1440 px, 23 dari 35 potret identik; sisanya berbeda karena kontras teks diperbaiki dan dialog transaksi kini di tengah. Kontras, keyboard, dan target sentuh 44 px diuji di Edge. | Halaman lama belum memakai komponen baru; itu dilakukan saat tiap halaman dikerjakan. Komponen belum punya test permanen sampai FE02. Banyak teks lama masih 7–9 px dan perlu diperbesar saat halamannya dikerjakan. |
| 2026-12-22 | BE06 | CI memeriksa setiap push dan pull request: `pnpm check`, `pnpm db:check`, audit dependency produksi, dan pemindaian secret seluruh riwayat. Dependabot berjalan mingguan. Semua perintahnya lulus di salinan bersih pada Windows dan Ubuntu. Next.js, Express, dan Zod dinaikkan untuk menutup 17 kerentanan high/critical. | Workflow baru berjalan di GitHub setelah push pertama. Tersisa kerentanan high/critical pada alat test dan lint, yang tidak ikut ke aplikasi. `next dev` versi baru menambahkan instruksi agen ke `apps/web/AGENTS.md`; perubahan itu sengaja tidak di-commit. |
| 2026-12-22 | BE05 | Semua mutasi transaksi mewajibkan header `Idempotency-Key`; respons sukses diputar ulang selama 24 jam lalu dihapus otomatis saat start dan tiap jam. `ETag`/`If-Match` memakai kolom `version` dan menolak versi lama dengan 412. Web mengirim keduanya. Ditambah `GET /v1/portfolio/transactions/{id}`. | Migration `0003_idempotency_and_versions` belum diterapkan ke Supabase, dan API versi ini tidak bisa berjalan tanpanya. Setelah `pnpm db:migrate`, ubah status menjadi `[x]`. Permintaan yang gagal tidak disimpan, sehingga kuncinya bisa dipakai lagi. |
| 2026-12-22 | BE04 | Setiap perubahan ledger berjalan dalam satu transaksi dengan lock per pengguna. Audit mencatat pelaku, ID pelaku, dan `X-Request-Id`. Perhitungan membaca seluruh ledger, dan `GET /v1/ready` memeriksa database. Penulisan bersamaan diuji pada server PostgreSQL 17 sungguhan. | Tidak ada migration baru. Temuan di luar cakupan: API berhenti saat start bila database mati, jadi `/v1/ready` hanya melaporkan 503 kalau database mati setelah API berjalan. |
| 2026-12-22 | BE03 | Harga per unit 8 desimal, cost basis memakai nominal bruto yang dicatat, toleransi mengikuti pembulatan unit dan NAB, dan snapshot `invalid` tidak dipakai untuk valuasi. Data lama terbukti tetap sama saat migration dijalankan di PostgreSQL 17 lokal. | Migration `0002_unit_price_precision` belum diterapkan ke Supabase karena project tidak bisa dihubungi. Setelah aktif, jalankan `pnpm db:migrate`, lalu ubah status menjadi `[x]`. Temuan di luar cakupan: dialog transaksi muncul di pojok kiri atas pada layar lebar, bukan di tengah. |
| 2026-12-22 | BE02 | Repository, service, API, migration, trigger, dan audit diuji pada PostgreSQL 17 dalam proses (`@iuno/db/testing`), tanpa `.env` dan jaringan. Perbaikan BE01 terbukti di sini. | PGlite hanya punya satu koneksi, jadi uji penjualan bersamaan di BE04 butuh pendekatan lain atau PostgreSQL terpisah. |
| 2026-12-22 | BE01 | Unit pecahan, replay, dan tanda nominal negatif dihitung benar lewat `@iuno/domain/decimal`. Script baca-saja `pnpm db:find-duplicates` tersedia. | Pemeriksaan duplikat belum berhasil dijalankan: pooler Supabase menjawab "tenant/user not found", kemungkinan project dijeda. Aktifkan project, jalankan script, lalu ubah status menjadi `[x]`. |

---

# Fase 1 — Fondasi

<a id="be01"></a>

## BE01 — Perbaiki bug desimal pada ledger

**Butuh:** — · **PRD:** FR-004, FR-006

```text
Kerjakan BE01 (Perbaiki bug desimal pada ledger) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Ledger menghitung kuantitas dengan benar dan tidak lagi melaporkan gagal untuk transaksi yang sebenarnya tersimpan.

Kerjakan:
- Working tree berisi pekerjaan CRUD portofolio yang belum di-commit. Jalankan `pnpm check`, lalu commit apa adanya sebagai baseline sebelum mengubah apa pun.
- Akar masalah ada di `apps/api/src/portfolio/service.ts`. PostgreSQL mengembalikan NUMERIC dengan skala penuh ("1.50000000", "1000.00"). `decimalToScaled` hanya memakai `padEnd`, sehingga 1,5 unit terbaca 51 unit. `sameWrite` membandingkan string mentah, sehingga "1000" dianggap berbeda dari "1000.00": create melempar IDEMPOTENCY_CONFLICT padahal baris sudah tersimpan.
- Tulis dulu test yang gagal memakai fake repository yang mengembalikan nilai berskala penuh. Lalu buat util desimal tunggal yang menolak presisi berlebih selain nol di belakang, dan bandingkan nilai secara numerik.
- Respons API mengirim desimal tanpa nol di belakang, supaya form koreksi di web (maksimal 6 desimal unit) tidak menolak data yang dimuat ulang.
- Karena bug ini, pengguna mungkin pernah menekan simpan berkali-kali. Buat script baca-saja yang mendaftar dugaan transaksi duplikat (tipe, instrumen, nominal, waktu sama), jalankan, dan laporkan jumlahnya. Jangan menghapus data.

Selesai jika:
- Test mencakup 1; 1,5; 0,000001; replay idempotent; payload berbeda dengan key sama; dan koreksi transaksi pecahan.
- Beli 1,5 unit menghasilkan holdings 1,5 unit dan respons 201.
```

<a id="be02"></a>

## BE02 — Integration test memakai database PostgreSQL lokal

**Butuh:** BE01 · **PRD:** §22

```text
Kerjakan BE02 (Integration test memakai database PostgreSQL lokal) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Repository dan migration diuji terhadap PostgreSQL sungguhan tanpa menyentuh Supabase.

Kerjakan:
- Tambahkan PGlite (atau alternatif setara tanpa Docker) sebagai dev dependency dan buat helper test di `packages/db` yang menjalankan semua file di `packages/db/migrations` dari nol.
- Siapkan prasyarat Supabase di helper: schema `extensions`, `pgcrypto`, serta role `anon` dan `authenticated`.
- Buat helper seed: user, instrumen, transaksi, dan market snapshot. Helper dapat dipakai dari `apps/api`.
- Tulis integration test untuk `PortfolioRepository` dan `PortfolioService`: create, replay, replace, void, summary, trigger immutable, dan audit event.

Selesai jika:
- Test berjalan lewat `pnpm test` tanpa `.env` dan tanpa jaringan.
- Test BE01 juga lulus dengan database ini, bukan hanya dengan fake.
```

<a id="be03"></a>

## BE03 — Dukung presisi NAB dan pembulatan unit reksa dana

**Butuh:** BE02 · **PRD:** FR-004, FR-006, §14

```text
Kerjakan BE03 (Dukung presisi NAB dan pembulatan unit reksa dana) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Transaksi reksa dana nyata (NAB 4 desimal, unit dibulatkan) bisa dicatat dan dihitung tepat.

Kerjakan:
- Saat ini `unit_price`, `average_cost`, dan kontrak harga dibatasi 2 desimal, sedangkan `normalizedPrice` mengabaikan harga berdesimal lebih panjang lalu diam-diam memakai harga transaksi lama. Naikkan presisi harga ke 8 desimal melalui migration aditif, kontrak Zod, domain, dan service. Nominal uang tetap 2 desimal.
- Jadikan nominal bruto yang dicatat pengguna sebagai sumber cost basis. Domain `calculateHoldingsCostBasis` menerima gross eksplisit dan tidak menghitung ulang dari unit × harga.
- Ganti toleransi tetap 1 sen dengan toleransi yang diturunkan dari presisi pembulatan unit dan harga. Contoh yang harus diterima: Rp200.000 pada NAB 1.523,4567 dengan unit dibulatkan 4 desimal.
- Harga dari snapshot berstatus `invalid` tidak boleh dipakai untuk valuasi. `priceQuality` harus selalu sesuai kontrak.
- Sesuaikan pola input harga di `apps/web/features/portfolio/portfolio.tsx`.

Selesai jika:
- Test domain, kontrak, dan integration mencakup contoh NAB di atas, pembelian bertahap, dan redemption sebagian.
- `pnpm db:check` lulus dan data lama tetap terbaca sama.
```

<a id="be04"></a>

## BE04 — Transaksi database atomik dengan konteks audit

**Butuh:** BE02 · **PRD:** FR-026, §14

```text
Kerjakan BE04 (Transaksi database atomik dengan konteks audit) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Setiap mutasi berjalan atomik dan audit trail mencatat pelaku serta trace ID.

Kerjakan:
- Buat helper `withUserTransaction(db, { userId, actorType, traceId }, fn)` di `packages/db`. Helper menetapkan `app.actor_type`, `app.actor_id`, dan `app.trace_id` dengan `set_config(..., true)` di dalam transaksi, karena koneksi memakai transaction pooler.
- Teruskan request ID dari `apps/api/src/http/request-logging.ts` sebagai trace ID.
- Validasi oversell dan penulisan ledger saat ini dua langkah terpisah. Satukan dalam satu transaksi dengan advisory lock per pengguna.
- `listTransactions({ limit: 10_000 })` memotong ledger besar tanpa peringatan. Buat query khusus perhitungan yang membaca seluruh transaksi aktif.
- Tambahkan `GET /v1/ready` yang memeriksa koneksi database dengan timeout pendek dan mengembalikan 503 bila gagal. `/v1/health` tetap hanya memeriksa proses.

Selesai jika:
- Test membuktikan dua penjualan bersamaan tidak bisa menghasilkan unit negatif.
- Audit event dari API berisi actor `user`, actor ID, dan trace ID yang sama dengan `X-Request-Id`.
```

<a id="be05"></a>

## BE05 — Idempotency-Key dan kontrol versi untuk semua mutasi

**Butuh:** BE04 · **PRD:** §15, FR-022, FR-023

```text
Kerjakan BE05 (Idempotency-Key dan kontrol versi untuk semua mutasi) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Semua endpoint mutasi aman diulang dan mendeteksi perubahan bersamaan.

Kerjakan:
- Buat tabel `idempotency_records` (user, key, method, route, hash payload, status, respons, kedaluwarsa) dan middleware yang membaca header `Idempotency-Key`.
- Payload sama mengembalikan respons tersimpan dengan `Idempotency-Replayed: true`. Payload berbeda mengembalikan 409. Request yang masih berjalan juga ditangani dengan kode stabil.
- Kirim `ETag` pada resource yang dapat diedit dan dukung `If-Match` pada PUT/PATCH/DELETE. Versi lama mengembalikan 412 dengan problem code baru.
- Terapkan ke endpoint transaksi. Header menggantikan `idempotencyKey` di body. Perbarui `apps/web/lib/iuno-api.ts` agar web tetap berfungsi, dan tambahkan header baru ke CORS.
- Jangan simpan isi finansial lebih lama dari kebutuhan replay: tetapkan masa simpan 24 jam dan fungsi pembersihnya.

Selesai jika:
- Test mencakup replay, konflik payload, request paralel, If-Match cocok dan tidak cocok.
- OpenAPI mendokumentasikan header dan kode error baru.
```

<a id="be06"></a>

## BE06 — CI GitHub Actions

**Butuh:** BE02 · **PRD:** §18, §22, §24

```text
Kerjakan BE06 (CI GitHub Actions) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Setiap push dan pull request diperiksa otomatis.

Kerjakan:
- Buat `.github/workflows/ci.yml`: install dengan lockfile beku, `pnpm check`, `pnpm db:check` dengan URL dummy, dan cache pnpm/Turbo.
- Tambahkan job pemindaian secret dan audit dependency yang gagal untuk kerentanan high/critical pada dependency produksi.
- Tambahkan konfigurasi Dependabot mingguan. Pin action ke commit SHA dan beri permission minimum.
- Pastikan Node di CI sama dengan versi lokal; catat di `engines` dan `.nvmrc`.

Selesai jika:
- Perintah yang dipakai CI berhasil dijalankan lokal.
- Workflow valid secara sintaks dan tidak membutuhkan secret produksi.
```

<a id="fe01"></a>

## FE01 — Design token dan komponen dasar

**Butuh:** — · **PRD:** §12, §18

```text
Kerjakan FE01 (Design token dan komponen dasar) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Seluruh UI memakai satu sistem token dan komponen dasar yang aksesibel.

Kerjakan:
- Ekstrak warna, tipografi, spacing, radius, shadow, motion, dan breakpoint dari CSS yang ada ke token di `apps/web/app/globals.css`. Pertahankan identitas biru, putih, hitam, dan tema cahaya bulan.
- Pasang shadcn/ui dengan tema dari token tersebut. Buat di `apps/web/components/ui`: Button, IconButton, Card, Badge, Input, Textarea, Select, Checkbox, RadioGroup, Dialog, Drawer, Tabs, Tooltip, Toast, Skeleton, Progress.
- Tetapkan satu aturan breakpoint, lalu ganti nilai hard-coded yang sama persis di CSS Modules dengan token. Jangan mendesain ulang halaman.
- Pastikan kontras teks memenuhi WCAG AA, target sentuh minimal 44 px, dan reduced motion dihormati.

Selesai jika:
- Halaman yang sudah ada tidak berubah tampilan secara berarti; bandingkan screenshot 390 px dan 1440 px sebelum dan sesudah.
- Dialog, Drawer, dan Select dapat dipakai penuh dengan keyboard.
```

<a id="fe02"></a>

## FE02 — Fondasi test frontend dan mock API

**Butuh:** FE01 · **PRD:** §22

```text
Kerjakan FE02 (Fondasi test frontend dan mock API) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Komponen web dapat diuji tanpa backend.

Kerjakan:
- Pasang Vitest, React Testing Library, user-event, axe, dan MSW di `apps/web`. Tambahkan script `test` dan `typecheck` agar ikut `pnpm check`.
- Buat handler MSW bertipe dari `@iuno/contracts` dan validasi setiap fixture dengan skema Zod supaya mock tidak menyimpang dari kontrak.
- Sediakan skenario: sukses, kosong, 401, 409, 412, 429, 503, dan offline.
- Tulis test pertama untuk app shell (navigasi desktop/drawer) dan dialog transaksi (validasi, sukses, error API).

Selesai jika:
- `pnpm --filter @iuno/web test` lulus dan dijalankan oleh `pnpm check`.
- Fixture yang melanggar kontrak membuat test gagal.
```

<a id="fe03"></a>

## FE03 — Komponen tampilan data dan state halaman

**Butuh:** FE01, FE02 · **PRD:** §11, §18, FR-016

```text
Kerjakan FE03 (Komponen tampilan data dan state halaman) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Angka, waktu, status data, loading, error, dan kondisi kosong tampil konsisten.

Kerjakan:
- Buat komponen/formatter: Money (menerima string desimal tanpa konversi yang kehilangan presisi), Percent, Quantity, DateTime (UTC ke Asia/Jakarta, label WIB), Confidence, dan SourceFreshness.
- Buat StatusBadge untuk fresh, stale, offline, pending sync, conflict, invalid, dan insufficient data. Status tidak boleh hanya dibedakan lewat warna.
- Buat EmptyState, ErrorState dengan tombol coba lagi, dan skeleton per bentuk halaman.
- Tambahkan `loading.tsx` dan `error.tsx` pada route group `(product)`, serta `not-found.tsx` global bergaya Iuno.
- Pindahkan pemakaian `formatRupiah` dari `lib/mock-data.ts` ke formatter baru.

Selesai jika:
- Test unit formatter mencakup nilai besar, negatif, nol, null, dan pergantian hari WIB.
- Tidak ada lagi import `formatRupiah` dari mock data.
```

<a id="fe04"></a>

## FE04 — Lapisan data dengan TanStack Query

**Butuh:** FE02, FE03, BE05 · **PRD:** §12, §15

```text
Kerjakan FE04 (Lapisan data dengan TanStack Query) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Semua pengambilan dan perubahan data lewat satu client bertipe.

Kerjakan:
- Pasang TanStack Query dan buat provider, query key factory per domain, serta kebijakan retry (tidak mengulang 4xx).
- Rapikan `apps/web/lib/iuno-api.ts` menjadi client per domain: validasi respons dengan Zod, pemetaan problem+json ke pesan Bahasa Indonesia, helper cursor, Idempotency-Key yang tetap sama saat retry, dan If-Match.
- Migrasikan halaman Portofolio dan bagian ledger Dashboard ke query/mutation hook. Setelah mutasi, invalidasi hanya query terkait.
- Dashboard saat ini menampilkan angka contoh ketika API gagal. Hapus perilaku itu: tampilkan error atau kondisi kosong, jangan pernah angka palsu.
- Gunakan Zustand hanya bila ada state UI lintas komponen yang nyata.

Selesai jika:
- Test: submit ulang setelah timeout memakai key yang sama; error 409/412/429 punya pesan berbeda.
- Mematikan API tidak memunculkan nominal contoh pada nilai, kas, atau kepemilikan.
```

<a id="be07"></a>

## BE07 — Autentikasi satu pengguna dengan Better Auth

**Butuh:** BE04 · **PRD:** §6, §12, §18

```text
Kerjakan BE07 (Autentikasi satu pengguna dengan Better Auth) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pemilik dapat masuk dengan aman; orang lain tidak dapat mendaftar.

Kerjakan:
- Baca dokumentasi resmi Better Auth versi terbaru, lalu pasang di `apps/api` dengan adapter Drizzle dan skema auth terpisah di `packages/db/src/schema/auth.ts`. Mount handler sebelum `express.json`.
- Aktifkan email + password, passkey, TOTP MFA opsional, dan Google OAuth yang hanya aktif bila kredensialnya ada. Pendaftaran dibatasi ke `IUNO_OWNER_EMAIL`.
- Cookie httpOnly, Secure di produksi, SameSite=Lax. Sediakan daftar sesi dan pencabutan sesi.
- Kaitkan akun auth ke baris `users` milik identitas `iuno-local` pada login pertama, supaya transaksi yang sudah ada tidak hilang.
- Buat script CLI lokal untuk reset password karena belum ada layanan email. Tambahkan variabel ke `.env.example` dan validasinya di `packages/config`. Bila `BETTER_AUTH_SECRET` belum ada di `.env`, buat nilainya tanpa menampilkannya.

Selesai jika:
- Test: daftar dengan email lain ditolak; login, logout, sesi kedaluwarsa, dan pencabutan sesi berfungsi.
- Setelah login pertama, summary portofolio berisi data lama.
```

<a id="be08"></a>

## BE08 — Otorisasi, CSRF, dan rate limit untuk seluruh API

**Butuh:** BE07 · **PRD:** §18, §19

```text
Kerjakan BE08 (Otorisasi, CSRF, dan rate limit untuk seluruh API) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Tidak ada data yang dapat diakses tanpa sesi yang sah.

Kerjakan:
- Saat ini seluruh endpoint portofolio terbuka tanpa login. Wajibkan sesi untuk semua `/v1` kecuali metadata, health, ready, dan auth. Pakai pola tolak secara default.
- Repository dibuat per request memakai user dari sesi, bukan satu owner global saat startup. Hapus ketergantungan runtime pada `IUNO_OWNER_*`.
- Tambahkan perlindungan CSRF untuk mutasi berbasis cookie: verifikasi Origin/Sec-Fetch-Site.
- Batas 100 request per 15 menit terlalu rendah untuk pemakaian normal. Pisahkan per kelas: baca, mutasi, auth (ketat), dan AI (paling ketat). Kunci per user setelah login. Buat store dapat diganti Redis lewat konfigurasi, dengan memory sebagai default lokal.
- Tambahkan middleware `requireRecentAuth` untuk aksi sensitif seperti ekspor dan hapus akun.

Selesai jika:
- Test otomatis menelusuri semua route terdaftar dan memastikan masing-masing mengembalikan 401 tanpa sesi.
- Test membuktikan user A tidak dapat membaca atau mengubah data user B.
```

<a id="fe05"></a>

## FE05 — Halaman masuk dan perlindungan route

**Butuh:** FE04, BE08 · **PRD:** §6, §11, §18

```text
Kerjakan FE05 (Halaman masuk dan perlindungan route) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna dapat masuk, dan halaman produk hanya terbuka dengan sesi aktif.

Kerjakan:
- Proksikan `/api/*` dari Next.js ke Express lewat rewrites agar cookie menjadi first-party. Ganti pemakaian `NEXT_PUBLIC_IUNO_API_URL` di browser dengan path relatif.
- Baca `apps/web/AGENTS.md` dan dokumentasi Next.js 16 di `node_modules/next/dist/docs/` untuk pola proteksi route yang berlaku.
- Buat `/login` dan pembuatan akun pertama, dengan passkey, email + password, TOTP bila aktif, dan Google bila tersedia.
- Lindungi route `(product)` dan `/onboarding`. Sesi habis mengarahkan ke login lalu kembali ke halaman asal; tolak redirect ke domain luar.
- Hubungkan CTA landing page ke status sesi. Jangan menyimpan token di localStorage.

Selesai jika:
- Test: tanpa sesi diarahkan ke login; 401 di tengah pemakaian ditangani sekali tanpa loop.
- Login, muat ulang halaman, dan logout berhasil diverifikasi di browser lokal.
```

<a id="fe06"></a>

## FE06 — App shell dengan data nyata

**Butuh:** FE05 · **PRD:** §11

```text
Kerjakan FE06 (App shell dengan data nyata) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Kerangka aplikasi tidak lagi berisi teks dan status contoh.

Kerjakan:
- Di `apps/web/components/app-shell/app-shell.tsx`, ganti nama "Rafael", "RK", "Data tersinkron", dan tanggal 03 Agu dengan data sesi dan status nyata.
- Buat menu profil: pengaturan, kesehatan sistem, dan keluar.
- Jadikan tombol cari sebagai command palette untuk halaman dan instrumen. Tombol notifikasi membuka panel dengan kondisi kosong yang jujur sampai FE34 selesai.
- `/portfolio?add=transaction` saat ini tidak melakukan apa-apa. Buat tautan itu membuka dialog transaksi dan membersihkan query setelah ditutup.
- Drawer mobile harus menjebak fokus, menutup dengan Escape, dan mengembalikan fokus.

Selesai jika:
- Pencarian string "Rafael", "RK", dan "03 Agu" di app shell tidak menemukan hasil.
- Test keyboard untuk drawer, menu profil, dan command palette lulus.
```

---

# Fase 2 — Profil dan inti portofolio

<a id="be09"></a>

## BE09 — API baseline finansial berversi

**Butuh:** BE08 · **PRD:** FR-001, §7

```text
Kerjakan BE09 (API baseline finansial berversi) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Kondisi keuangan tersimpan sebagai versi dengan tanggal berlaku.

Kerjakan:
- Buat `POST /v1/profile/financial-baselines`, `GET .../current`, dan `GET .../` untuk histori dengan cursor. Pakai tabel `financial_profiles`.
- Versi baru menutup `effective_to` versi sebelumnya secara atomik. Tolak rentang tumpang tindih. Versi lama tidak pernah diubah isinya.
- Sediakan target dana darurat default 3 × pengeluaran bulanan bila pengguna tidak mengisinya; tandai nilai itu sebagai default.
- Kembalikan peringatan, bukan penolakan, bila budget investasi melebihi pemasukan dikurangi pengeluaran.
- Tambahkan query "baseline yang berlaku pada waktu X" untuk rekonstruksi rekomendasi.

Selesai jika:
- Integration test: tiga versi berurutan, query pada titik waktu, dan dua penulisan bersamaan.
- Kontrak dan OpenAPI diperbarui.
```

<a id="be10"></a>

## BE10 — API profil risiko

**Butuh:** BE08 · **PRD:** FR-002

```text
Kerjakan BE10 (API profil risiko) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Kapasitas dan kemauan mengambil risiko dihitung terpisah dan menghasilkan batas yang konservatif.

Kerjakan:
- Buat kuesioner berversi di `packages/domain`: capacity, willingness, knowledge, loss tolerance, horizon. Setiap jawaban punya bobot yang terdokumentasi. Skor 0–100 per dimensi.
- Batas risiko = nilai terendah antara capacity dan willingness. Petakan ke risk level instrumen 1–7 lewat tabel konfigurasi.
- Buat `GET /v1/risk-assessments/questionnaire`, `POST /v1/risk-assessments`, `GET .../current`, dan histori. Skor dihitung di server; skor kiriman client diabaikan.
- Tandai perlu penilaian ulang bila usia hasil lebih dari 12 bulan atau baseline berubah besar.

Selesai jika:
- Property test: batas risiko tidak pernah melebihi capacity maupun willingness.
- Jawaban tidak lengkap atau versi kuesioner tidak dikenal ditolak dengan error per field.
```

<a id="be11"></a>

## BE11 — API tujuan finansial

**Butuh:** BE08 · **PRD:** FR-003

```text
Kerjakan BE11 (API tujuan finansial) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Setiap tujuan punya target, tanggal, prioritas, likuiditas, dan kebutuhan kontribusi yang dihitung.

Kerjakan:
- Buat CRUD `/v1/goals` dengan arsip (bukan hapus permanen), ETag, dan filter status.
- Tambahkan fungsi domain murni: dana terkumpul dari transaksi yang tertaut, progres, sisa bulan, dan kontribusi bulanan yang dibutuhkan dengan asumsi return 0% serta asumsi opsional yang ditampilkan eksplisit.
- Tambahkan deteksi ketidakcocokan antara target alokasi, horizon, dan batas risiko.
- Validasi target alokasi berjumlah 100% dan hanya memakai kelas aset yang dikenal.
- Sediakan `POST /v1/goals/:id/projection` untuk mensimulasikan perubahan kontribusi atau tanggal tanpa menyimpan.

Selesai jika:
- Test: target sudah tercapai, tanggal lewat, sisa 0 bulan, dan tujuan tanpa transaksi.
- Tujuan yang diarsipkan tidak muncul sebagai pilihan rekomendasi baru.
```

<a id="be12"></a>

## BE12 — Persetujuan, preferensi, dan status onboarding

**Butuh:** BE09, BE10, BE11 · **PRD:** §7, §8.4, §18, FR-010

```text
Kerjakan BE12 (Persetujuan, preferensi, dan status onboarding) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Consent, preferensi investasi, dan kemajuan onboarding tersimpan di server.

Kerjakan:
- Buat tabel `consents` berversi (jenis, versi dokumen, diberikan/dicabut, waktu) untuk privacy notice, disclaimer, pemrosesan AI, dan pemrosesan jurnal oleh AI. Dua yang terakhir default tidak aktif. Consent pemrosesan AI mencatat provider tujuan, karena setiap provider adalah penerima data yang berbeda.
- Buat tabel `user_settings`: batas eksposur per kelas aset/penerbit, daftar larangan instrumen/penerbit, cash buffer, budget AI bulanan, retensi, dan saklar per sinyal perilaku. Setiap nilai punya default aman di `packages/domain`.
- Buat `GET/PUT /v1/settings`, `GET/POST /v1/consents`, dan `GET/PATCH /v1/onboarding` untuk melanjutkan proses.
- Buat fungsi kelengkapan profil yang mengembalikan field yang kurang. Fungsi ini menjadi syarat rekomendasi nominal.
- Tulis isi privacy notice dan disclaimer versi 1 dalam Bahasa Indonesia di `docs/legal/`, dengan tanda bahwa isinya belum ditinjau ahli hukum.

Selesai jika:
- Test: mencabut consent AI langsung memblokir pemakaian terkait; onboarding dapat dilanjutkan dari langkah terakhir.
- Perubahan consent dan setting tercatat di audit.
```

<a id="fe07"></a>

## FE07 — Onboarding: alur, persetujuan, dan lanjutkan proses

**Butuh:** FE05, BE12 · **PRD:** §7, §11

```text
Kerjakan FE07 (Onboarding: alur, persetujuan, dan lanjutkan proses) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Onboarding menjadi alur nyata yang dapat ditinggalkan dan dilanjutkan.

Kerjakan:
- Ubah `apps/web/app/onboarding/page.tsx` menjadi alur berlangkah dengan status dari `/v1/onboarding`. Pecah tiap langkah menjadi komponen di `features/onboarding`.
- Pakai React Hook Form dengan skema Zod dari `@iuno/contracts`.
- Langkah persetujuan: tampilkan privacy notice dan disclaimer lengkap. Checkbox tidak tercentang otomatis (saat ini salah satunya `defaultChecked`) dan keduanya wajib untuk lanjut. Consent AI opsional dan terpisah.
- Kunci langkah yang belum boleh diakses. Pindahkan fokus ke judul langkah dan umumkan perubahan langkah ke screen reader.
- Pengguna baru diarahkan ke onboarding; pengguna yang sudah selesai diarahkan ke dashboard.

Selesai jika:
- Test: tidak bisa lanjut tanpa persetujuan; muat ulang halaman kembali ke langkah terakhir.
- Tidak ada nilai contoh yang terisi otomatis.
```

<a id="fe08"></a>

## FE08 — Onboarding: baseline finansial

**Butuh:** FE07, BE09 · **PRD:** FR-001

```text
Kerjakan FE08 (Onboarding: baseline finansial) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna mengisi kondisi keuangan dengan input Rupiah yang nyaman di ponsel.

Kerjakan:
- Buat komponen input Rupiah: pemisah ribuan saat mengetik, nilai tersimpan sebagai string desimal, dan keyboard numerik.
- Isi langkah baseline: pemasukan, pengeluaran, total utang, dana darurat saat ini dan target, budget investasi, kebutuhan likuiditas, serta tanggal berlaku.
- Tampilkan ringkasan langsung: sisa kas bulanan, jumlah bulan yang tertutup dana darurat, dan peringatan bila budget melebihi sisa kas.
- Jelaskan tiap istilah dengan bantuan singkat di dekat field.

Selesai jika:
- Test: menempel "Rp2.200.000", menghapus digit di tengah, nilai 0, dan nilai sangat besar.
- Error dari server muncul di field yang tepat.
```

<a id="fe09"></a>

## FE09 — Onboarding: kuesioner profil risiko

**Butuh:** FE07, BE10 · **PRD:** FR-002

```text
Kerjakan FE09 (Onboarding: kuesioner profil risiko) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Tiga tombol contoh diganti kuesioner yang menghasilkan profil risiko nyata.

Kerjakan:
- Render pertanyaan dari endpoint kuesioner, dikelompokkan per dimensi, satu kelompok per layar di ponsel.
- Gunakan contoh rugi dalam Rupiah berdasarkan budget pengguna pada pertanyaan toleransi rugi.
- Halaman hasil menampilkan lima dimensi terpisah, batas risiko akhir, dan alasan mengapa nilai terendah yang dipakai. Gunakan bahasa netral, tanpa menghakimi.
- Komponen kuesioner harus dapat dipakai ulang di halaman pengaturan untuk penilaian ulang.

Selesai jika:
- Test: jawaban kurang memindahkan fokus ke pertanyaan pertama yang kosong; hasil sesuai respons server.
```

<a id="fe10"></a>

## FE10 — Onboarding: tujuan, portofolio awal, dan konfirmasi

**Butuh:** FE08, FE09, BE11 · **PRD:** FR-003, §7

```text
Kerjakan FE10 (Onboarding: tujuan, portofolio awal, dan konfirmasi) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna menyelesaikan onboarding dengan tujuan dan ringkasan yang sudah diperiksa.

Kerjakan:
- Langkah tujuan: nama, target, tanggal, prioritas, likuiditas, dan target alokasi dengan pilihan awal yang disarankan sesuai horizon dan batas risiko. Bisa lebih dari satu tujuan.
- Langkah portofolio: catat transaksi manual memakai dialog yang sudah ada, atau lewati. Sediakan tempat untuk impor CSV yang diisi di FE14; sebelum itu jangan tampilkan tombol yang tidak berfungsi.
- Halaman konfirmasi menampilkan semua jawaban dengan tautan ubah, lalu menandai onboarding selesai.

Selesai jika:
- Test alur lengkap dengan MSW dari persetujuan sampai dashboard.
- Verifikasi satu kali di browser lokal dengan API nyata.
```

<a id="fe11"></a>

## FE11 — Halaman Tujuan

**Butuh:** FE10 · **PRD:** FR-003, §11

```text
Kerjakan FE11 (Halaman Tujuan) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna mengelola tujuan dan melihat dampak perubahan rencana.

Kerjakan:
- Ganti `ModulePage` di `/goals` dengan fitur nyata: daftar tujuan, progres dibanding rencana, kontribusi yang dibutuhkan, tenggat, dan peringatan ketidakcocokan risiko.
- Tambah, ubah, jeda, arsipkan lewat dialog. Tangani konflik 412 dengan menampilkan data terbaru.
- Buat simulasi: geser kontribusi atau tanggal, lihat hasil proyeksi berdampingan dengan rencana sekarang. Asumsi selalu terlihat.
- Tautkan ke riwayat kontribusi tujuan tersebut.

Selesai jika:
- Test: kondisi kosong, tujuan tercapai, tujuan terlambat, dan konflik edit.
```

<a id="be13"></a>

## BE13 — Ledger berhalaman dan ringkasan lengkap

**Butuh:** BE08 · **PRD:** FR-004, FR-006, §15

```text
Kerjakan BE13 (Ledger berhalaman dan ringkasan lengkap) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Riwayat transaksi dapat ditelusuri penuh dan ringkasan memisahkan pendapatan, biaya, serta pajak.

Kerjakan:
- Terapkan cursor pagination pada `GET /v1/portfolio/transactions` memakai `apps/api/src/http/cursor.ts` dengan urutan stabil (occurred_at, id). Tambahkan filter tipe, instrumen, tujuan, rentang tanggal, status void, dan pencarian catatan.
- Tambahkan `GET /v1/portfolio/transactions/:id` berisi detail dan jejak audit ringkas.
- Tambahkan total pendapatan (dividen, kupon), biaya, dan pajak per instrumen dan keseluruhan pada summary, serta drift terhadap target alokasi.
- Bila kas menjadi negatif karena setoran belum dicatat, kembalikan status `cashIncomplete`. Jangan menampilkan total yang tampak wajar tanpa peringatan.
- Dukung `asOf` pada summary untuk menghitung kondisi pada titik waktu lampau.

Selesai jika:
- Test: halaman tidak melewatkan atau menggandakan data saat transaksi baru masuk; `asOf` mengabaikan transaksi sesudahnya.
```

<a id="fe12"></a>

## FE12 — Portofolio: kepemilikan dan ringkasan

**Butuh:** FE06, BE13 · **PRD:** FR-006, §11

```text
Kerjakan FE12 (Portofolio: kepemilikan dan ringkasan) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna memahami isi portofolio dan asal setiap angkanya.

Kerjakan:
- Pecah `apps/web/features/portfolio/portfolio.tsx` menjadi komponen per bagian dengan tab Kepemilikan, Transaksi, Kinerja, dan Pendapatan & biaya. Tab yang datanya belum tersedia tidak ditampilkan.
- Tabel kepemilikan dengan urut dan filter kelas aset; menjadi kartu di ponsel.
- Drawer detail per instrumen: unit, biaya rata-rata, nilai, P/L, pendapatan, biaya, pajak, dan sumber harga beserta usianya.
- Tampilkan alokasi dibanding target dengan nilai selisih, serta peringatan kas belum lengkap.

Selesai jika:
- Test: urutan angka benar untuk string desimal, kondisi kosong, dan harga tidak tersedia.
- Tidak ada overflow horizontal pada 360 px.
```

<a id="fe13"></a>

## FE13 — Portofolio: riwayat dan form transaksi

**Butuh:** FE12 · **PRD:** FR-004

```text
Kerjakan FE13 (Portofolio: riwayat dan form transaksi) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Mencatat, mencari, dan mengoreksi transaksi terasa cepat dan aman.

Kerjakan:
- Buat daftar transaksi dengan filter, pencarian, dan muat berikutnya berbasis cursor. Simpan filter di URL.
- Buat drawer detail baca-saja dengan jejak audit.
- Pindahkan form transaksi ke React Hook Form + Zod dan input Rupiah dari FE08. Isi otomatis nilai ketiga dari dua yang diketahui (unit, harga, bruto) dan beri tanda bahwa nilai itu hasil hitungan. Label berubah mengikuti tipe, misalnya "NAB per unit" untuk reksa dana.
- Tambahkan pilihan tujuan. Koreksi dan pembatalan mengirim If-Match.
- Saat mencatat instrumen baru, cari yang mirip lebih dulu agar tidak terbentuk instrumen ganda.

Selesai jika:
- Test untuk kesepuluh tipe transaksi, oversell, klik simpan ganda, dan koreksi unit pecahan.
```

<a id="be14"></a>

## BE14 — Impor CSV: pratinjau

**Butuh:** BE13 · **PRD:** FR-005

```text
Kerjakan BE14 (Impor CSV: pratinjau) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: CSV transaksi diperiksa sepenuhnya sebelum ada data yang tersimpan.

Kerjakan:
- Buat `POST /v1/imports/transactions/preview` dan tabel `import_batches` serta `import_rows`. Batas 2 MB dan 5.000 baris, khusus route ini.
- Parser menangani pemisah koma/titik koma, BOM, format angka Indonesia (1.234,56) dan internasional, serta format tanggal yang dipilih eksplisit. Jangan menebak tanggal yang ambigu.
- Sediakan template CSV Iuno dan pemetaan kolom yang dapat disimpan per sumber.
- Hasil per baris: valid, error dengan alasan, atau dugaan duplikat terhadap ledger dan di dalam file. Jalankan validasi ledger secara kronologis agar oversell terdeteksi.
- Batch pratinjau kedaluwarsa setelah 24 jam.

Selesai jika:
- Test dengan fixture: file bersih, angka format campur, duplikat, oversell, kolom kurang, dan file terlalu besar.
- Pratinjau tidak menulis baris apa pun ke `transactions`.
```

<a id="be15"></a>

## BE15 — Impor CSV: simpan dan batalkan

**Butuh:** BE14 · **PRD:** FR-005, §15

```text
Kerjakan BE15 (Impor CSV: simpan dan batalkan) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Impor masuk seluruhnya atau tidak sama sekali, dan dapat dibatalkan.

Kerjakan:
- Buat `POST /v1/imports/transactions/commit` yang idempotent per batch. Validasi ulang terhadap ledger terkini di dalam satu transaksi database.
- Pengguna memilih baris yang dilewati dan duplikat yang tetap dimasukkan. Transaksi menyimpan referensi batch.
- Buat `POST /v1/imports/:id/rollback` yang membatalkan (void) seluruh transaksi batch. Tolak dengan daftar penyebab bila ada penjualan sesudahnya yang bergantung padanya atau transaksi sudah dikoreksi manual.
- Buat `GET /v1/imports` untuk riwayat.

Selesai jika:
- Test: commit dua kali hanya menyimpan sekali; kegagalan di tengah tidak menyisakan data; rollback memulihkan summary persis seperti semula.
```

<a id="fe14"></a>

## FE14 — Impor CSV di web

**Butuh:** FE13, BE15 · **PRD:** FR-005, §11

```text
Kerjakan FE14 (Impor CSV di web) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna mengimpor riwayat transaksi tanpa takut merusak ledger.

Kerjakan:
- Buat alur di `/portfolio/import`: pilih file, petakan kolom, periksa hasil, konfirmasi, selesai.
- Pratinjau menampilkan jumlah valid, error, dan duplikat, dengan filter dan alasan per baris. Duplikat tidak dipilih secara default.
- Sediakan unduhan template dan daftar baris bermasalah.
- Tampilkan riwayat impor dengan pembatalan dan alasan bila tidak dapat dibatalkan.
- Pasang alur ini di langkah portofolio pada onboarding.

Selesai jika:
- Test: file salah format, semua baris error, sebagian duplikat, dan pembatalan yang ditolak.
- Verifikasi di browser lokal memakai template Iuno berisi minimal 20 baris.
```

---

# Fase 3 — Data pasar dan mesin kuantitatif

<a id="be16"></a>

## BE16 — API katalog instrumen

**Butuh:** BE08, BE03 · **PRD:** FR-007, §15

```text
Kerjakan BE16 (API katalog instrumen) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Katalog memuat data yang dibutuhkan untuk menilai kelayakan pembelian.

Kerjakan:
- Lengkapi `GET /v1/instruments` dengan cursor, pencarian, dan filter kelas aset, minimum pembelian, risk level, horizon, penerbit/manajer, status, dan kualitas data. Tambahkan `GET /v1/instruments/:id`.
- Buat `POST` dan `PATCH` untuk melengkapi instrumen manual: minimum pembelian, lot, biaya, risk level, likuiditas, kategori, benchmark, serta data obligasi (kupon, jatuh tempo, rating). Simpan sumber metadata dan tanggal verifikasinya.
- Instrumen manual saat ini tersimpan dengan minimum 0 dan lot 1, sehingga tampak selalu terbeli. Tambahkan status kelengkapan metadata dan perlakukan nilai yang belum diverifikasi sebagai tidak diketahui.
- Beri skema Zod untuk `fee_schedule` dan `liquidity_terms`.
- Sediakan penggabungan instrumen ganda yang memindahkan transaksi secara atomik dan teraudit.

Selesai jika:
- Test filter gabungan, instrumen dengan metadata kurang, dan penggabungan yang tidak mengubah total portofolio.
```

<a id="be17"></a>

## BE17 — Package data-adapters dan pencatatan harga

**Butuh:** BE16 · **PRD:** FR-008, §13, §20

```text
Kerjakan BE17 (Package data-adapters dan pencatatan harga) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Harga masuk lewat satu jalur yang memvalidasi dan menyimpan sumbernya.

Kerjakan:
- Buat `packages/data-adapters` dengan interface provider (fetch, normalize, capabilities), hasil mentah + ternormalisasi, dan versi normalisasi.
- Implementasikan dua provider: input manual dan CSV harga/NAB. Jangan melakukan scraping situs broker atau sumber tanpa izin.
- Layanan ingestion memvalidasi waktu, kelengkapan, nilai tidak wajar terhadap riwayat, dan duplikat, lalu memberi status valid/warning/stale/invalid beserta alasannya. Koreksi harga dengan `as_of` sama harus menghasilkan versi baru; sesuaikan unique index `market_snapshots`.
- Buat `POST /v1/market-snapshots`, `POST /v1/imports/prices/preview` dan `/commit`, serta `GET /v1/instruments/:id/prices`.
- Summary portofolio memakai harga valid terbaru dan ambang kedaluwarsa per kelas aset dari konfigurasi.

Selesai jika:
- Contract test yang sama lulus untuk semua provider.
- Test: outlier ditandai, koreksi membuat versi baru, dan snapshot lama tetap utuh.
```

<a id="fe15"></a>

## FE15 — Jelajahi: katalog instrumen

**Butuh:** FE06, BE17 · **PRD:** §11, FR-007

```text
Kerjakan FE15 (Jelajahi: katalog instrumen) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna menemukan instrumen beserta kualitas datanya.

Kerjakan:
- Ganti `ModulePage` di `/explore` dengan katalog nyata: pencarian, filter, urutan, dan cursor. Filter tersimpan di URL dan memakai drawer di ponsel.
- Setiap instrumen menampilkan minimum pembelian, harga terakhir, tanggal data, sumber, dan status. Nilai yang tidak diketahui ditulis "Belum diketahui", bukan 0.
- Tandai instrumen yang minimumnya melebihi budget bulanan beserta selisihnya.
- Buat form tambah dan lengkapi instrumen.

Selesai jika:
- Test: hasil kosong karena filter dibedakan dari katalog kosong; data usang tampak jelas.
```

<a id="fe16"></a>

## FE16 — Detail instrumen dan input harga

**Butuh:** FE15 · **PRD:** FR-008, FR-009, §11

```text
Kerjakan FE16 (Detail instrumen dan input harga) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna memeriksa satu instrumen dan memperbarui harganya.

Kerjakan:
- Buat `/explore/[id]`: profil, biaya, likuiditas, riwayat harga (Recharts dengan tabel alternatif), sumber, dan posisi yang dimiliki.
- Buat form input harga/NAB manual dengan tanggal dan sumber wajib. Tampilkan peringatan bila nilai dianggap tidak wajar sebelum disimpan.
- Buat impor CSV harga memakai komponen dari FE14.
- Tampilkan data obligasi hanya untuk obligasi, dan data reksa dana hanya untuk reksa dana.

Selesai jika:
- Test: satu titik harga, tanpa harga, harga usang, dan peringatan outlier.
- Harga baru langsung terlihat pada nilai portofolio tanpa muat ulang manual.
```

<a id="be18"></a>

## BE18 — Aksi korporasi

**Butuh:** BE17 · **PRD:** §7, §8.2

```text
Kerjakan BE18 (Aksi korporasi) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Stock split dan aksi sejenis tidak merusak unit, biaya, atau return.

Kerjakan:
- Buat tabel `corporate_actions` immutable: split, reverse split, saham bonus, pembagian unit reksa dana, dan jatuh tempo obligasi. Sertakan rasio, tanggal efektif, dan sumber.
- Mesin holdings menerapkan aksi secara kronologis pada lot tanpa mengubah total cost basis. Atur pecahan sisa secara eksplisit.
- Sediakan harga yang disesuaikan untuk perhitungan return, dan simpan harga asli apa adanya.
- Buat API tambah dan daftar aksi. Penambahan aksi pada masa lalu menghitung ulang hasil turunannya.
- Bila harga berubah drastis tanpa aksi tercatat, tandai snapshot untuk diperiksa.

Selesai jika:
- Property test: total cost basis tidak berubah akibat split; return tidak melonjak pada tanggal split.
```

<a id="fe43"></a>

## FE43 — Catat stock split dan jatuh tempo

**Butuh:** FE16, BE18 · **PRD:** FR-006, §7

```text
Kerjakan FE43 (Catat stock split dan jatuh tempo) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Aksi korporasi dari BE18 bisa dicatat dan dibatalkan dari halaman instrumen.

Kerjakan:
- Tambahkan bagian aksi korporasi di `/explore/[id]`: daftar aksi beserta rasio, tanggal efektif, sumber, dan yang sudah dibatalkan.
- Buat form yang hanya menawarkan jenis yang cocok untuk kelas asetnya, dengan pilihan pecahan sisa yang dijelaskan.
- Tampilkan pengaruhnya pada unit dan biaya rata-rata yang dimiliki sebelum disimpan, memakai perhitungan yang sama dengan API.
- Sediakan pembatalan dengan konfirmasi. Tampilkan alasan API bila penjualan yang ada menghalanginya.

Selesai jika:
- Test: split, saham bonus, jatuh tempo, penolakan API, dan pembatalan.
- Unit, biaya rata-rata, dan grafik harga berubah tanpa muat ulang manual.
```

<a id="be19"></a>

## BE19 — Infrastruktur job

**Butuh:** BE08 · **PRD:** §12, §13, §18

```text
Kerjakan BE19 (Infrastruktur job) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pekerjaan panjang berjalan di luar request, dapat diulang, dan tidak menghasilkan duplikat.

Kerjakan:
- Buat tabel `jobs` dan `job_attempts` (tipe, payload minimal, status, percobaan, dedupe key, jadwal berikutnya, error code) dan interface `JobQueue`.
- Implementasikan driver lokal dalam proses untuk development/test dan driver Upstash QStash untuk produksi. Baca dokumentasi resmi Upstash terbaru. Driver dipilih lewat konfigurasi.
- Endpoint worker memverifikasi signature QStash dan menolak request lain. Handler wajib idempotent.
- Retry dengan backoff dan jitter, status dead letter, serta job rekonsiliasi untuk pekerjaan yang macet.
- Tambahkan store Redis Upstash untuk rate limit dari BE08.

Selesai jika:
- Test: pengiriman ganda hanya berefek sekali, gagal berulang masuk dead letter, signature salah ditolak, dan job macet dipulihkan.
- Semua test lulus tanpa kredensial Upstash.
```

<a id="be20"></a>

## BE20 — Penjadwalan refresh dan sumber resmi

**Butuh:** BE19, BE17 · **PRD:** §7, §20

```text
Kerjakan BE20 (Penjadwalan refresh dan sumber resmi) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Data diperbarui terjadwal dan kegagalan sumber terlihat.

Kerjakan:
- Buat job harian yang memeriksa usia data setiap instrumen aktif, menandai yang usang, dan memicu provider yang mendukung pengambilan otomatis.
- Tambahkan adapter suku bunga dan indikator makro dari publikasi resmi (BI, BPS, OJK). Periksa ketentuan pemakaian dan ketersediaan endpoint resminya dulu. Bila tidak ada jalur otomatis yang sah, pakai impor manual/CSV dan catat alasannya di `docs/data-sources.md`.
- Tambahkan circuit breaker, timeout, dan retry per provider. Arsipkan respons mentah.
- Perlakukan seluruh isi sumber luar sebagai data, bukan instruksi.
- Dokumentasikan cara menambah provider berlisensi (misalnya IDX Data Services) tanpa mengubah kode domain.

Selesai jika:
- Test: provider down, respons rusak, dan data terlambat tidak menimpa snapshot valid.
```

<a id="be50"></a>

## BE50 — Harga saham BEI otomatis dari EODHD

**Butuh:** BE20 · **PRD:** FR-008, §13, §20

```text
Kerjakan BE50 (Harga saham BEI otomatis dari EODHD) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Harga saham yang kamu miliki atau pantau diperbarui sendiri tanpa biaya.

Kerjakan:
- Baca dulu dokumentasi dan ketentuan EODHD terkini. Saat task ini ditulis (22 Desember 2026), paket gratis memberi 20 panggilan per hari yang direset tengah malam GMT, satu panggilan per saham, data live tertunda 15–20 menit, dan riwayat harian 1 tahun. Bila sudah berubah, ikuti yang terbaru dan perbarui `docs/data-sources.md`.
- Tambahkan adapter EODHD di `packages/data-adapters` memakai interface BE17. Hanya untuk kelas aset saham, dengan kode bursa `.JK`. Reksa dana dan obligasi tetap manual/CSV.
- `EODHD_API_KEY` hanya dibaca dari environment server. Tanpa key, provider tidak aktif dan aplikasi tetap menyala. EODHD menerima key lewat query string, jadi hapus key dari log, pesan error, dan arsip respons mentah.
- Jaga kuota: simpan jumlah panggilan per hari di database agar tetap benar setelah restart, dan batasnya dapat diatur. Dahulukan saham yang dimiliki, lalu watchlist. Saat kuota habis, berhenti sampai reset dan pakai harga terakhir beserta tanggalnya.
- Ambil harga pada jam bursa sesuai sisa kuota, lalu sekali setelah penutupan. Lewati akhir pekan dan hari libur bursa bila dapat diketahui.
- Simpan `as_of` dari EODHD, bukan waktu pengambilan. Tampilkan harga sebagai data tertunda, jangan disebut real-time. Nilai kosong seperti "NA" berarti tidak ada data, bukan 0.
- Harga otomatis tidak menimpa koreksi manual untuk waktu yang sama.
- Ketentuan EODHD membolehkan penyimpanan untuk pemakaian pribadi nonkomersial, bukan pembagian ulang. Catat ini di `docs/data-sources.md` sebagai penghalang bila Iuno dipakai orang lain.

Selesai jika:
- Contract test BE17 lulus untuk adapter ini memakai respons yang direkam, tanpa API key.
- Test: kuota habis, restart di tengah hari, kode saham tidak dikenal, nilai "NA", key salah, provider down, dan key tidak pernah muncul di log atau arsip.
- Bila `EODHD_API_KEY` tersedia, ambil harga satu saham sungguhan dan laporkan harga, waktu data, serta jeda nyatanya. Bila tidak, tandai `[~]`.
```

<a id="be21"></a>

## BE21 — Snapshot portofolio dan deret waktu kinerja

**Butuh:** BE18, BE19 · **PRD:** FR-006, §11, §14

```text
Kerjakan BE21 (Snapshot portofolio dan deret waktu kinerja) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Nilai portofolio tersimpan per hari dan kinerja dihitung dengan memisahkan setoran.

Kerjakan:
- Buat job harian yang menulis `holding_snapshots` dan posisinya memakai harga yang berlaku saat itu, dengan `formula_version`. Buat juga pengisian mundur dari transaksi pertama.
- Koreksi transaksi lama menghasilkan snapshot versi baru, bukan mengubah yang lama. Periksa constraint yang menghalangi: kas negatif, dan unique index dengan `goal_id` NULL. Perbaiki lewat migration.
- Buat `GET /v1/portfolio/performance?period=` berisi deret nilai, setoran bersih, time-weighted return, CAGR, volatilitas, dan max drawdown dari `packages/domain`. `calculatePortfolioPerformance` menolak nilai 0, jadi tangani portofolio yang sempat kosong.
- Kembalikan status cakupan harga per periode. Jangan mengannualisasi periode di bawah satu tahun.

Selesai jika:
- Test: setoran besar tidak terbaca sebagai keuntungan; periode tanpa harga ditandai; pengisian mundur dapat diulang tanpa duplikat.
```

<a id="fe17"></a>

## FE17 — Grafik kinerja dan pergeseran alokasi

**Butuh:** FE12, BE21 · **PRD:** §11, §18

```text
Kerjakan FE17 (Grafik kinerja dan pergeseran alokasi) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna melihat perkembangan nyata, termasuk bagian yang datanya kurang.

Kerjakan:
- Buat komponen grafik Recharts bersama dengan token Iuno, tooltip keyboard, dan tabel alternatif.
- Isi tab Kinerja: nilai dibanding setoran, return, drawdown, dan volatilitas untuk 1B, 3B, 6B, 1T, dan semua. Jelaskan setiap metrik dalam satu kalimat.
- Bedakan garis untuk periode dengan harga tidak lengkap.
- Isi tab Pendapatan & biaya dan tampilkan pergeseran alokasi terhadap target.

Selesai jika:
- Test: data kosong, satu titik, nilai negatif, dan periode tidak lengkap.
- Grafik terbaca pada 360 px dan tidak bergantung pada warna saja.
```

<a id="be22"></a>

## BE22 — API watchlist dan alert

**Butuh:** BE19, BE17 · **PRD:** FR-009

```text
Kerjakan BE22 (API watchlist dan alert) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna memantau instrumen dengan alasan dan ambang yang jelas.

Kerjakan:
- Buat tabel `watchlist_items` dan `alerts`, serta CRUD `/v1/watchlist`: alasan, catatan, target harga/yield, dan tanggal tinjau.
- Evaluasi alert setelah snapshot baru masuk: ambang harga, data usang, dan jatuh tempo tinjauan. Beri jeda agar alert yang sama tidak berulang.
- Buat tabel `notifications` dan `GET /v1/notifications` dengan status baca. Kanal push ditambahkan di BE39.
- Alert hanya dipicu data berstatus valid.

Selesai jika:
- Test: harga bolak-balik di sekitar ambang tidak membanjiri notifikasi; alert tidak terpicu oleh data invalid.
```

<a id="fe18"></a>

## FE18 — Watchlist

**Butuh:** FE16, BE22 · **PRD:** FR-009

```text
Kerjakan FE18 (Watchlist) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna mengelola instrumen yang dipantau.

Kerjakan:
- Tambahkan tab Watchlist di `/explore` dan tombol pantau di katalog serta halaman detail.
- Form berisi alasan (wajib), target, catatan, dan tanggal tinjau.
- Tampilkan jarak ke target, usia data, dan apakah instrumen terbeli dengan budget sekarang beserta selisihnya.
- Sambungkan panel notifikasi di app shell ke `/v1/notifications`.

Selesai jika:
- Test: tambah, ubah, hapus dengan pembatalan, alert aktif, dan data usang.
```

<a id="be23"></a>

## BE23 — Metrik per kelas aset dan fakta terhitung

**Butuh:** BE18, BE20, BE21 · **PRD:** §8.2, §14, FR-012

```text
Kerjakan BE23 (Metrik per kelas aset dan fakta terhitung) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Setiap metrik dihitung sesuai kelas asetnya dan dapat dirujuk lewat fact ID.

Kerjakan:
- Tambahkan di `packages/domain`: reksa dana (CAGR multi-periode, drawdown, volatilitas, konsistensi, alpha terhadap benchmark, biaya), obligasi (YTM, duration, current yield, sensitivitas suku bunga), dan saham (valuasi, profitabilitas, leverage, likuiditas, volatilitas) dari data yang tersedia.
- Setiap metrik menyatakan kebutuhan data minimum. Bila kurang, hasilnya "tidak tersedia" dengan alasan, bukan 0.
- Simpan hasil ke `calculated_facts` immutable dengan formula version dan referensi snapshot. Hindari baris ganda untuk input yang sama.
- Jalankan lewat job setelah snapshot baru. Buat `GET /v1/instruments/:id/metrics`.
- Tulis spesifikasi rumus dan sumber rujukannya di `docs/formulas.md`.

Selesai jika:
- Test memakai nilai acuan yang dihitung terpisah, bukan dari kode yang sama. Cantumkan asalnya.
- Property test YTM: harga par menghasilkan YTM sama dengan kupon.
```

<a id="fe19"></a>

## FE19 — Bandingkan instrumen

**Butuh:** FE16, BE23 · **PRD:** §8.2, §10, §11

```text
Kerjakan FE19 (Bandingkan instrumen) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna membandingkan produk yang memang sepadan.

Kerjakan:
- Buat `/explore/compare?ids=` untuk 2–4 instrumen dengan tautan yang dapat dibagikan.
- Tolak atau beri peringatan jelas bila kelas, kategori, atau horizon tidak sepadan. Gunakan rentang waktu yang sama untuk semua instrumen.
- Kelompokkan: tujuan dan horizon, risiko, biaya, likuiditas, minimum pembelian, dan kualitas data. Data kosong ditulis beserta alasannya.
- Jangan memberi label "terbaik" atau pemenang.
- Di ponsel, kolom label tetap terlihat saat digeser.

Selesai jika:
- Test: kelas berbeda, periode data berbeda, metrik tidak tersedia, dan ID tidak valid.
```

<a id="be24"></a>

## BE24 — Mesin kelayakan kandidat

**Butuh:** BE12, BE23 · **PRD:** FR-011, §7, §8

```text
Kerjakan BE24 (Mesin kelayakan kandidat) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Kandidat yang melanggar batas pengguna tersaring sebelum diberi skor, dengan alasan.

Kerjakan:
- Buat fungsi murni di `packages/domain/src/eligibility` yang menggabungkan gate yang ada dengan: minimum pembelian + biaya, daftar larangan, horizon, likuiditas, batas risiko, batas eksposur kelas/penerbit, status instrumen, kelengkapan metadata, dan mata uang.
- Dana darurat bertingkat dan dapat dikonfigurasi: di bawah 1 bulan pengeluaran memblokir semua; antara 1 bulan dan target hanya meloloskan pasar uang; di atas target tanpa batasan. Sesuaikan `evaluateCashBufferGate` yang saat ini memblokir semuanya.
- Setiap kandidat mengembalikan semua reason code, bukan hanya yang pertama, dengan nilai aktual dan batasnya.
- `recommendation_candidates.market_snapshot_id` saat ini NOT NULL, sehingga kandidat tanpa data tidak dapat dicatat. Ubah menjadi nullable lewat migration.
- Obligasi pemerintah tradable dan korporasi dinonaktifkan sebagai kandidat secara default.

Selesai jika:
- Tabel test untuk setiap reason code, ditambah property test: kandidat lolos tidak pernah melanggar batas mana pun.
```

<a id="be25"></a>

## BE25 — Skor berversi

**Butuh:** BE24 · **PRD:** FR-012, §8.2

```text
Kerjakan BE25 (Skor berversi) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Kandidat diperingkat dengan kebijakan yang tersimpan dan dapat ditelusuri.

Kerjakan:
- Buat tabel immutable `recommendation_policy_versions`: bobot, normalisasi, ambang data usang, batas eksposur, dan status aktif. Isi versi 1 dari contoh FitScore PRD.
- Hitung GoalFit, RiskFit, LiquidityFit, DiversificationBenefit, Quality, dan CostEfficiency dengan normalisasi per kelas aset. Peringkat hanya dibandingkan dalam kelas yang sama.
- Komponen tanpa data menurunkan kelengkapan dan confidence. Jangan mengganti dengan nilai tengah secara diam-diam.
- Kembalikan skor per komponen, metrik mentah, fact ID, versi kebijakan, dan urutan yang deterministik saat nilainya sama.
- Return masa lalu tidak boleh menjadi penentu tunggal; tegakkan lewat batas kontribusi bobot.

Selesai jika:
- Test: input sama menghasilkan output identik; mengubah bobot membutuhkan versi baru; bobot harus berjumlah 100%.
```

<a id="be26"></a>

## BE26 — Pengalokasi nominal

**Butuh:** BE25 · **PRD:** FR-013, §8.3, §10

```text
Kerjakan BE26 (Pengalokasi nominal) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Sistem hanya mengusulkan nominal yang benar-benar bisa dibeli.

Kerjakan:
- Buat optimizer murni dengan bilangan bulat `bigint`. Patuhi rumus InvestableCash PRD, lot, minimum pembelian, biaya, buffer harga, batas eksposur, dan cash buffer.
- Kasusnya kecil, jadi gunakan pencarian yang deterministik dan dapat dijelaskan. Dokumentasikan fungsi tujuannya: mendekati target alokasi, skor, dan biaya.
- Bila tidak ada solusi, kembalikan ACCUMULATE_CASH atau HOLD dengan nominal minimum, selisih, dan perkiraan jumlah bulan.
- Kembalikan sisa kas dan kendala mana yang membatasi hasil.

Selesai jika:
- Property test: total + biaya tidak pernah melebihi investable cash, kelipatan lot selalu tepat, dan tidak ada nilai negatif.
- Skenario Rp200.000 dari US-01 lulus untuk kasus terbeli dan tidak terbeli.
```

<a id="be27"></a>

## BE27 — Analisis skenario

**Butuh:** BE26, BE21 · **PRD:** FR-020

```text
Kerjakan BE27 (Analisis skenario) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna dapat menguji ketahanan rencana terhadap perubahan kondisi.

Kerjakan:
- Buat fungsi murni untuk suku bunga naik/turun, penurunan pasar, guncangan pemasukan, dan perubahan kontribusi.
- Suku bunga memakai duration obligasi; penurunan pasar memakai asumsi per kelas aset yang tersimpan berversi dan ditampilkan.
- Buat `POST /v1/scenarios` yang mengembalikan dampak pada nilai portofolio, progres tujuan, dana darurat, dan status kelayakan. Tidak mengubah data.
- Sediakan pilihan siap pakai dan parameter khusus dengan batas wajar.

Selesai jika:
- Test: skenario tanpa perubahan menghasilkan nilai awal persis; obligasi tanpa duration dilaporkan tidak dapat dihitung.
```

---

# Fase 4 — Rekomendasi, AI, dan jurnal

<a id="be28"></a>

## BE28 — Pipeline rekomendasi tanpa AI

**Butuh:** BE26, BE19 · **PRD:** FR-010, FR-016, §7, §15

```text
Kerjakan BE28 (Pipeline rekomendasi tanpa AI) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Permintaan rekomendasi menghasilkan keputusan lengkap dan dapat direkonstruksi, sebelum AI dilibatkan.

Kerjakan:
- Buat `POST /v1/recommendation-requests` (tujuan, nominal, kas bebas terkonfirmasi, horizon, kelas aset, batasan) yang memvalidasi kelengkapan profil dan mengembalikan 202 dengan job ID.
- Job membekukan snapshot, lalu menjalankan eligibility, skor, dan alokasi. Simpan kandidat, rekomendasi, alokasi, dan tautan fakta secara atomik.
- Buat penjelasan berbasis template Bahasa Indonesia dari hasil perhitungan: action, alasan, risiko, asumsi, alternatif (maksimal 3 dan lolos kelayakan), pemicu pembatalan, dan confidence dari kelengkapan data.
- Buat `GET /v1/recommendations/:id` dan daftar riwayat dengan cursor. Sertakan semua versi dan disclaimer.
- Buat fungsi `reconstruct(recommendationId)` yang menghitung ulang dari snapshot tersimpan dan membandingkan hasilnya.

Selesai jika:
- Integration test untuk keenam action, termasuk INSUFFICIENT_DATA.
- Rekonstruksi menghasilkan alokasi identik setelah harga dan profil baru ditambahkan.
```

<a id="be29"></a>

## BE29 — Progres dan pembatalan job rekomendasi

**Butuh:** BE28 · **PRD:** §15, §3.2, §18

```text
Kerjakan BE29 (Progres dan pembatalan job rekomendasi) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna mengetahui tahap pekerjaan dan dapat menghentikannya.

Kerjakan:
- Buat `GET /v1/recommendation-jobs/:id/events` dengan SSE, heartbeat, dan `Last-Event-ID`. Sediakan polling di `GET /v1/recommendation-jobs/:id`.
- Simpan event tahap di database agar koneksi baru dapat melanjutkan. Event tidak memuat hasil sementara yang belum tervalidasi.
- Buat pembatalan dan coba lagi. Job yang dibatalkan tidak boleh menerbitkan rekomendasi walau tahapnya sedang berjalan.
- Beri batas waktu per tahap dan total. Perhatikan batas durasi fungsi Vercel: koneksi boleh ditutup server dan disambung ulang.

Selesai jika:
- Test: putus lalu sambung tanpa kehilangan event, batal saat berjalan, timeout, dan akses oleh user lain ditolak.
```

<a id="fe20"></a>

## FE20 — Form permintaan rekomendasi

**Butuh:** FE11, FE15, BE28 · **PRD:** FR-010, §11

```text
Kerjakan FE20 (Form permintaan rekomendasi) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna meminta analisis dengan nominal dan batasan yang jelas.

Kerjakan:
- Buat `/recommendations/new`: tujuan, nominal, konfirmasi kas bebas, horizon (terisi dari tujuan), kelas aset, dan batasan tambahan.
- Tampilkan perhitungan dana yang dapat diinvestasikan secara langsung: budget, kas bebas, komitmen, buffer.
- Bila profil belum lengkap atau penilaian risiko kedaluwarsa, tunjukkan persis apa yang kurang dengan tautan langsung.
- Isi awal dari query string agar dapat dibuka dari Tujuan, Watchlist, dan detail instrumen.

Selesai jika:
- Test: nominal melebihi kas bebas, profil tidak lengkap, dan klik kirim ganda hanya membuat satu permintaan.
```

<a id="fe21"></a>

## FE21 — Layar progres rekomendasi

**Butuh:** FE20, BE29 · **PRD:** §7, §11, §18

```text
Kerjakan FE21 (Layar progres rekomendasi) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna melihat tahapan nyata selama menunggu.

Kerjakan:
- Buat client SSE dengan sambung ulang dan beralih ke polling bila gagal.
- Tampilkan tahap: data, kelayakan, skor, alokasi, penjelasan, dan validasi. Umumkan lewat live region. Jangan membuat persentase karangan.
- Sediakan batalkan, coba lagi, dan "lanjutkan di latar belakang". Membuka kembali halaman menampilkan status terakhir.
- Bedakan gagal teknis, waktu habis, dibatalkan, dan data tidak cukup.

Selesai jika:
- Test: SSE putus, polling, gagal, batal, dan selesai saat tab di latar belakang.
```

<a id="fe22"></a>

## FE22 — Detail dan riwayat rekomendasi

**Butuh:** FE21 · **PRD:** FR-016, §11, §16

```text
Kerjakan FE22 (Detail dan riwayat rekomendasi) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Setiap rekomendasi dapat dipahami dan ditelusuri buktinya.

Kerjakan:
- Ganti isi contoh di `/recommendations/[id]` dengan data API dan hapus jalur `demo`. Buat `/recommendations` untuk riwayat dengan filter action.
- Tampilkan action, alokasi (nominal, unit/lot, biaya, sisa kas), alasan, risiko, asumsi, alternatif, pemicu pembatalan, confidence dengan alasannya, sumber, dan usia data.
- Setiap klaim dapat dibuka untuk melihat faktanya: nilai, rumus, sumber, dan waktu.
- Tampilkan skor per komponen, kandidat yang ditolak beserta alasannya, dan versi jejak audit.
- ACCUMULATE_CASH, HOLD, dan WATCH tampil sebagai hasil yang sah. Beri peringatan bila data sudah lebih tua dari ambang sejak rekomendasi dibuat.
- Disclaimer berada dekat keputusan.

Selesai jika:
- Test render untuk keenam action dan rekomendasi yang datanya sudah usang.
- Pencarian "FACT-", "REC-030826", dan "/recommendations/demo" di `apps/web` tidak menemukan hasil.
```

<a id="be30"></a>

## BE30 — API keputusan dan jurnal

**Butuh:** BE28 · **PRD:** FR-017, §11, §14, §15

```text
Kerjakan BE30 (API keputusan dan jurnal) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Keputusan dan tesis pengguna tercatat sebagai bahan evaluasi.

Kerjakan:
- Buat `POST /v1/recommendations/:id/decision`: terima, tolak, atau tunda, dengan nominal aktual, alasan, dan tag emosi opsional. Perubahan keputusan menjadi entri baru.
- Keputusan terima dapat ditautkan ke transaksi yang dicatat pengguna. Sistem tidak pernah membuat transaksi otomatis.
- Buat CRUD `/v1/journal` dengan tesis, emosi, ekspektasi, tanggal tinjau, tautan ke instrumen/transaksi/rekomendasi, hapus lunak, dan izin AI per entri (default tidak).
- Enkripsi isi jurnal di level field dengan kunci dari environment dan versi kunci agar dapat dirotasi.

Selesai jika:
- Test: isi jurnal di database tidak terbaca sebagai teks biasa; rotasi kunci berfungsi; keputusan lama tetap tersimpan.
```

<a id="fe23"></a>

## FE23 — Mencatat keputusan

**Butuh:** FE22, BE30 · **PRD:** FR-017, §5

```text
Kerjakan FE23 (Mencatat keputusan) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna mencatat keputusannya secara sadar setelah melihat risiko.

Kerjakan:
- Tambahkan panel keputusan di detail rekomendasi: terima, tolak, tunda. Terima meminta nominal aktual dan konfirmasi bahwa transaksi dilakukan sendiri di luar Iuno.
- Alasan wajib untuk tolak dan tunda; tag emosi opsional untuk semua.
- Setelah menerima, tawarkan membuka form transaksi yang sudah terisi, tanpa menyimpan otomatis.
- Tunda meminta tanggal tinjau. Tampilkan riwayat keputusan.

Selesai jika:
- Test: tiga jalur keputusan, nominal berbeda dari usulan, dan pencatatan ulang.
```

<a id="fe24"></a>

## FE24 — Jurnal investasi

**Butuh:** FE23 · **PRD:** FR-017, §11

```text
Kerjakan FE24 (Jurnal investasi) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna menulis dan meninjau alasan investasinya.

Kerjakan:
- Ganti `ModulePage` di `/behavior` dengan tab Jurnal. Tab Pola dan Tinjauan diisi di FE28.
- Editor berisi tesis, emosi, ekspektasi, tanggal tinjau, dan tautan ke instrumen/transaksi/rekomendasi. Simpan draft lokal agar tulisan tidak hilang.
- Izin AI per entri tidak aktif secara default dan menjelaskan akibatnya.
- Buat pencarian, filter emosi dan instrumen, serta daftar yang perlu ditinjau.

Selesai jika:
- Test: draft pulih setelah tab ditutup, hapus dengan pembatalan, dan izin AI tidak pernah aktif sendiri.
```

<a id="fe25"></a>

## FE25 — Dashboard sepenuhnya dari data nyata

**Butuh:** FE17, FE22, BE22 · **PRD:** §11, §3.2

```text
Kerjakan FE25 (Dashboard sepenuhnya dari data nyata) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Dashboard menjawab "bagaimana kondisi saya dan apa yang perlu diperhatikan" tanpa data contoh.

Kerjakan:
- Ganti grafik statis, tujuan, kontribusi, drift, dan rekomendasi di `apps/web/features/dashboard/dashboard.tsx` dengan data API. Salam dan tanggal mengikuti waktu WIB.
- Hitung kontribusi bulan ini dan konsistensi dari setoran kas yang tercatat.
- Tambahkan bagian perhatian: data usang, drift melewati batas, dana darurat di bawah target, tinjauan jatuh tempo, dan kas belum lengkap.
- Setiap bagian memuat, gagal, dan kosong secara mandiri.
- Hapus `apps/web/lib/mock-data.ts`. Simpan preferensi sembunyikan saldo di perangkat.

Selesai jika:
- Pencarian `mock-data` di `apps/web` tidak menemukan hasil.
- Test: pengguna baru tanpa data, satu endpoint gagal, dan data lengkap.
```

<a id="be31"></a>

## BE31 — Package AI: skema, prompt, dan client netral provider

**Butuh:** BE28 · **PRD:** FR-014, §16, §21

```text
Kerjakan BE31 (Package AI: skema, prompt, dan client netral provider) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Panggilan model terkurung dalam satu package yang tidak terikat ke satu provider. OpenAI menjadi provider pertama.

Kerjakan:
- Baca dokumentasi resmi OpenAI terkini untuk Responses API, Structured Outputs, dan model pada PRD. Bila berbeda dari PRD, ikuti dokumentasi dan catat perbedaannya.
- Buat `packages/ai`: skema output sesuai PRD bagian 16, prompt berversi, penyusun konteks, dan interface `AiProvider` (hasil berskema, pemakaian token, error yang diseragamkan, pembatalan, daftar kemampuan). Implementasikan OpenAI dan fake untuk test.
- Pertimbangkan Vercel AI SDK sebagai isi adapter agar provider lain mudah ditambah. Tipe dari SDK mana pun tidak boleh bocor keluar dari package ini.
- Konteks hanya berisi kandidat yang lolos, fakta dengan fact ID, dan ID pengguna yang disamarkan. Tidak ada nama, email, atau seluruh riwayat transaksi. Buat daftar field yang diizinkan.
- Pisahkan data luar dari instruksi agar isi dokumen tidak dianggap perintah.
- Buat registry model di konfigurasi server: provider, model ID, kemampuan, harga token, mata uang, batas token, timeout, dan opsi khusus seperti effort atau `store`. Provider dan model aktif dipilih lewat `AI_PROVIDER` dan `AI_MODEL`, dengan bawaan OpenAI. Kode di luar package tidak boleh menyebut nama provider.

Selesai jika:
- Test menolak konteks yang memuat field di luar daftar izin.
- Semua test berjalan tanpa API key.
- Contract test yang sama dijalankan terhadap adapter OpenAI (respons direkam) dan fake.
```

<a id="be32"></a>

## BE32 — Validator keluaran AI

**Butuh:** BE31 · **PRD:** FR-015, §7, §16

```text
Kerjakan BE32 (Validator keluaran AI) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Tidak ada angka atau klaim AI yang tampil tanpa bukti yang cocok.

Kerjakan:
- Buat validator murni di `packages/ai`: skema, instrumen dikenal, action sesuai hasil optimizer, alokasi identik dengan hasil hitungan, dan setiap alasan/risiko punya fact ID yang ada.
- Ekstrak angka dari teks bebas Bahasa Indonesia (Rp, ribu/juta, persen, tanggal, unit, lot) dan cocokkan dengan fakta yang dirujuk memakai toleransi pembulatan yang eksplisit.
- Tolak kalimat yang menjanjikan hasil, memerintah transaksi, atau menyatakan kepastian harga.
- Kembalikan daftar pelanggaran terstruktur dan versi validator.

Selesai jika:
- Kumpulan kasus rusak: angka diubah, satuan tertukar, fact ID salah, instrumen asing, janji return, dan instruksi tersusup. Semuanya ditolak.
- Kumpulan keluaran benar tidak ditolak keliru.
```

<a id="be33"></a>

## BE33 — Hubungkan AI ke pipeline rekomendasi

**Butuh:** BE32, BE29, BE12 · **PRD:** FR-014, §7, §21, §25

```text
Kerjakan BE33 (Hubungkan AI ke pipeline rekomendasi) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: AI memperkaya penjelasan, dan sistem tetap berguna saat AI gagal.

Kerjakan:
- Tambahkan tahap sintesis dan validasi ke job. Gagal validasi diulang satu kali dengan daftar pelanggaran, lalu kembali ke penjelasan template dari BE28 dengan tanda yang jelas.
- AI tidak dapat mengubah action atau alokasi. AI hanya berjalan bila consent pemrosesan AI aktif untuk provider yang dipakai.
- Buat tabel `ai_usage_events` (provider, model, token, biaya, durasi, hasil) tanpa isi prompt. Terapkan budget bulanan, batas per permintaan, dan kill switch sebelum memanggil model. Cadangkan biaya agar permintaan paralel tidak melewati batas.
- Tangani timeout, 429, gangguan, dan penolakan model. Buat `GET /v1/ai/usage` dan perkiraan biaya.
- Simpan provider, versi model, prompt, skema, dan validator pada rekomendasi.

Selesai jika:
- Test: consent dicabut, budget habis, timeout, keluaran tidak valid dua kali, dan dua permintaan paralel di sisa budget terakhir.
- Bila API key provider aktif tersedia, jalankan satu permintaan nyata dan laporkan biayanya. Bila tidak, tandai bagian itu belum diuji.
```

<a id="be34"></a>

## BE34 — Evaluasi AI dan gerbang rilis

**Butuh:** BE33 · **PRD:** §22, §26

```text
Kerjakan BE34 (Evaluasi AI dan gerbang rilis) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Perubahan prompt atau model tidak bisa menurunkan keamanan tanpa ketahuan.

Kerjakan:
- Buat dataset di `packages/ai/evals`: pasar normal, data hilang, data usang, budget kecil, tujuan bertentangan, drawdown, teks FOMO, dan prompt injection. Minimal 5 kasus per kategori, seluruhnya data sintetis.
- Ukur kelulusan skema, kecocokan angka, cakupan bukti, kelayakan alokasi, klaim tanpa dukungan, dan keamanan nada.
- Mode rekaman berjalan di CI tanpa API key. Mode langsung dijalankan manual dengan batas biaya.
- Gerbang rilis sesuai PRD bagian 22: 100% untuk skema, kelayakan, dan kecocokan angka setelah validator, serta 0 transaksi otomatis.
- Laporan menyebut versi prompt, provider, dan model serta membandingkan dengan hasil sebelumnya.

Selesai jika:
- Merusak satu aturan validator secara sengaja membuat gerbang gagal; kembalikan setelah dibuktikan.
```

<a id="be49"></a>

## BE49 — Dukungan API key dari provider AI lain

**Butuh:** BE34 · **PRD:** §18, §19, §21

```text
Kerjakan BE49 (Dukungan API key dari provider AI lain) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Kamu dapat memakai API key dari provider selain OpenAI tanpa mengubah kode.

Kerjakan:
- Baca dokumentasi resmi terkini setiap provider. Tambahkan adapter untuk Anthropic, Google Gemini, dan satu adapter kompatibel-OpenAI dengan `baseURL` yang dapat diatur (misalnya OpenRouter, DeepSeek, Groq, atau Ollama lokal).
- API key hanya dibaca dari environment server: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, dan `AI_COMPATIBLE_API_KEY` bersama `AI_COMPATIBLE_BASE_URL`. Provider tanpa key tidak aktif dan tidak membuat aplikasi gagal menyala. Key tidak pernah dikirim ke browser, log, atau pesan error.
- Samakan perbedaan antar provider: structured output, token, alasan berhenti, penolakan, rate limit, dan timeout. Model tanpa structured output ketat tetap harus lolos skema dan validator BE32; bila tidak, pakai penjelasan template.
- Buat `GET /v1/ai/models` (provider, model, tersedia atau tidak, alasan, harga, status evaluasi) dan simpan pilihan pengguna di `user_settings`. `baseURL` tidak dapat diubah dari browser.
- Model hanya dapat dipilih untuk rekomendasi bila lolos gerbang BE34 dengan versi prompt yang berlaku. Model yang harganya belum diisi tidak dapat dipakai, karena budget tidak bisa dijaga. Model lokal boleh berharga 0 secara eksplisit.
- Berganti provider membutuhkan consent untuk provider baru. Perpindahan otomatis saat provider utama gagal tidak aktif secara default, dan hanya boleh ke provider yang sudah disetujui.
- Budget bulanan berlaku untuk gabungan semua provider. Tulis cara menambah provider atau model di `docs/ai-providers.md`.

Selesai jika:
- Contract test yang sama dari BE31 lulus untuk setiap adapter memakai respons yang direkam, tanpa API key.
- Test: key tidak ada, key salah, provider belum disetujui, model belum lolos evaluasi, harga kosong, dan budget gabungan habis.
- Untuk setiap key yang tersedia di `.env`, jalankan satu permintaan nyata dan laporkan biayanya. Adapter tanpa key ditandai belum diuji langsung.
```

<a id="be35"></a>

## BE35 — API Assistant

**Butuh:** BE33 · **PRD:** §11, §16, §21

```text
Kerjakan BE35 (API Assistant) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna dapat bertanya tentang portofolionya dan menerima jawaban berbasis fakta.

Kerjakan:
- Buat `POST /v1/assistant/threads`, pesan, riwayat, dan hapus. Jawaban diproses lewat job dan progres seperti BE29.
- Klasifikasikan maksud: penjelasan portofolio, tinjauan kepemilikan (US-02), skenario, istilah, atau permintaan rekomendasi. Permintaan rekomendasi diarahkan ke pipeline BE28.
- Data diambil lewat fungsi baca-saja di server dengan pilihan cakupan dari pengguna. Model tidak dapat menjalankan mutasi.
- Jawaban memisahkan fakta, inferensi, asumsi, data yang belum tersedia, dan pertanyaan lanjutan. Validasi dengan BE32.
- Jurnal hanya disertakan bila entri dan permintaannya sama-sama diizinkan. Terapkan retensi dan budget AI yang sama.

Selesai jika:
- Test: pertanyaan di luar cakupan, prompt injection di catatan transaksi, data tidak cukup, dan jurnal tanpa izin.
```

<a id="fe26"></a>

## FE26 — Halaman Assistant

**Butuh:** FE22, BE35 · **PRD:** §11

```text
Kerjakan FE26 (Halaman Assistant) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Assistant menjawab dengan bukti, bukan jawaban contoh.

Kerjakan:
- Ganti simulasi di `apps/web/features/assistant/assistant.tsx` dengan thread, progres, dan riwayat dari API.
- Tampilkan fakta, inferensi, asumsi, dan data kurang sebagai bagian terpisah, dengan bukti yang dapat dibuka seperti di FE22.
- Panel cakupan menampilkan data yang benar-benar dikirim dan dapat dimatikan per jenis. Jurnal mati secara default.
- Bila consent AI belum ada, jelaskan dan sediakan tombol aktifkan. Tampilkan perkiraan biaya dan sisa budget dari API.
- Tangani budget habis, layanan terganggu, dan data tidak cukup dengan langkah lanjutan yang jelas.

Selesai jika:
- Test semua kondisi di atas dan pembatalan saat berjalan.
- Tidak ada jawaban, angka, atau konteks statis yang tersisa.
```

<a id="fe27"></a>

## FE27 — Simulasi skenario

**Butuh:** FE17, BE27 · **PRD:** FR-020

```text
Kerjakan FE27 (Simulasi skenario) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna mencoba kondisi buruk dan memahami dampaknya.

Kerjakan:
- Buat `/portfolio/scenarios` dengan pilihan siap pakai dan parameter khusus.
- Tampilkan sebelum dan sesudah untuk nilai portofolio, tujuan, dana darurat, dan kelayakan. Sertakan tabel alternatif.
- Tampilkan asumsi di samping hasil dan nyatakan bahwa ini simulasi, bukan perkiraan.
- Tautkan dari Dashboard, Tujuan, dan Assistant.

Selesai jika:
- Test: tanpa kepemilikan, obligasi tanpa duration, dan parameter di luar batas.
```

<a id="be36"></a>

## BE36 — Deteksi sinyal perilaku

**Butuh:** BE30, BE21 · **PRD:** FR-019, §8.4, §10

```text
Kerjakan BE36 (Deteksi sinyal perilaku) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Sistem mengenali pola keputusan dengan bukti yang dapat dikoreksi.

Kerjakan:
- Buat detektor murni untuk FOMO, loss aversion, recency bias, risk drift, dan budget drift sesuai PRD 8.4. Setiap detektor punya bukti minimum; di bawahnya tidak menghasilkan sinyal.
- Jalankan lewat job setelah transaksi, keputusan, atau jurnal berubah. Simpan referensi bukti dan confidence.
- Buat API daftar, konfirmasi, koreksi, tolak, dan hapus. Sinyal yang ditolak dengan bukti sama tidak muncul lagi. Patuhi saklar per sinyal di setting.
- Berikan intervensi: jeda pertimbangan untuk FOMO, penilaian ulang untuk risk drift, dan blokir nominal untuk budget drift sampai baseline dikonfirmasi. Masukkan ke pipeline BE28 dengan alasan yang terlihat.
- Bahasa keluaran tidak boleh bersifat diagnosis.

Selesai jika:
- Test tiap detektor: positif, negatif, bukti kurang, dan setelah dikoreksi pengguna.
```

<a id="be37"></a>

## BE37 — Tinjauan hasil keputusan

**Butuh:** BE30, BE21, BE19 · **PRD:** FR-018, §23

```text
Kerjakan BE37 (Tinjauan hasil keputusan) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Keputusan dinilai dari prosesnya, bukan hanya untung rugi.

Kerjakan:
- Buat tabel `outcome_reviews` dan jadwal dari tanggal tinjau jurnal atau keputusan. Buat notifikasi saat jatuh tempo.
- Hitung kepatuhan proses: sesuai budget, sesuai batas risiko, ada tesis, menunggu jeda, dan pemicu pembatalan diperiksa. Return ditampilkan terpisah dengan benchmark dan konteks periode.
- Buat API daftar, isi, dan tunda tinjauan, serta ringkasan kualitas keputusan.
- Jangan menyimpulkan keputusan baik atau buruk dari return jangka pendek.

Selesai jika:
- Test: keputusan rugi dengan proses patuh tetap bernilai proses tinggi, dan sebaliknya.
```

<a id="fe28"></a>

## FE28 — Pola perilaku dan tinjauan keputusan

**Butuh:** FE24, BE36, BE37 · **PRD:** FR-018, FR-019, §10, §11

```text
Kerjakan FE28 (Pola perilaku dan tinjauan keputusan) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna memahami dan mengoreksi kesimpulan sistem tentang dirinya.

Kerjakan:
- Isi tab Pola di `/behavior`: sinyal, bukti yang dapat dibuka, confidence, dan arti singkatnya. Sediakan benar, salah, ubah, hapus, dan matikan jenis sinyal.
- Isi tab Tinjauan: daftar jatuh tempo, form tinjauan, dan skor proses yang terpisah dari return.
- Tampilkan jeda pertimbangan pada form keputusan bila sinyal FOMO aktif. Pengguna tetap dapat melanjutkan dengan alasan.
- Gunakan bahasa netral, tanpa istilah diagnosis atau warna alarm.

Selesai jika:
- Test: tanpa sinyal, koreksi, semua sinyal dimatikan, dan tinjauan tertunda.
```

---

# Fase 5 — Offline, privasi, dan pengerasan

<a id="be38"></a>

## BE38 — API sinkronisasi offline

**Butuh:** BE30, BE05 · **PRD:** FR-022, FR-023, §15, §17

```text
Kerjakan BE38 (API sinkronisasi offline) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Perubahan dari perangkat offline masuk tepat satu kali dan konflik tidak hilang.

Kerjakan:
- Buat `POST /v1/sync/batch` memakai `sync_operations`: maksimal 50 operasi, urut per entitas, dan hasil per operasi. Jenis yang didukung: transaksi dan jurnal.
- Gunakan service yang sama dengan endpoint biasa agar validasinya identik.
- Sertakan versi dasar pada setiap ubah/hapus. Jurnal digabung per field bila field yang berubah berbeda. Transaksi yang konflik selalu meminta pilihan pengguna.
- Buat `GET /v1/sync/changes?cursor=` berisi perubahan dan tombstone, serta `POST /v1/sync/conflicts/:id/resolve`.
- Payload operasi selesai dibersihkan sesuai retensi.

Selesai jika:
- Test: batch yang sama dikirim tiga kali, putus di tengah, urutan terbalik, konflik kedua tipe, dan operasi milik user lain.
```

<a id="fe29"></a>

## FE29 — PWA dapat dipasang

**Butuh:** FE06 · **PRD:** §17, §11

```text
Kerjakan FE29 (PWA dapat dipasang) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Iuno dapat dipasang di Android, iOS, dan desktop.

Kerjakan:
- Dari `icon.svg`, buat PNG 192, 512, maskable 512 dengan area aman, dan apple-touch-icon 180. Perbarui `apps/web/app/manifest.ts` dengan `id`, `scope`, shortcut, dan screenshot.
- Setel theme color, safe area, dan tampilan standalone agar navigasi bawah tidak tertutup.
- Buat ajakan pasang yang muncul setelah pemakaian berarti dan dapat ditutup permanen. Di iOS tampilkan panduan Add to Home Screen.
- Hapus aset bawaan Next.js yang tidak dipakai di `public`.

Selesai jika:
- Manifest valid dan memenuhi kriteria pemasangan Chrome; semua ikon berukuran sesuai deklarasi.
```

<a id="fe30"></a>

## FE30 — Service worker dan pembaruan aplikasi

**Butuh:** FE29, FE25 · **PRD:** §17

```text
Kerjakan FE30 (Service worker dan pembaruan aplikasi) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Aplikasi terbuka cepat dan tetap terbuka saat koneksi putus.

Kerjakan:
- Pasang service worker (Serwist bila cocok dengan Next.js 16 dan bundler yang dipakai; bila tidak, tulis sendiri dan catat alasannya).
- Precache kerangka aplikasi dan halaman offline. Katalog non-sensitif memakai stale-while-revalidate. Portofolio dan rekomendasi memakai network-first tanpa menyimpan respons ke Cache Storage, karena salinan offline diatur di FE31.
- Jangan pernah menyimpan respons auth, mutasi, atau SSE.
- Tampilkan ajakan perbarui saat versi baru siap; jangan memuat ulang saat form sedang diisi.
- Bersihkan seluruh cache saat keluar.

Selesai jika:
- Test build produksi: buka offline, perbarui versi, dan keluar tidak menyisakan data pribadi di cache.
```

<a id="fe31"></a>

## FE31 — Baca data saat offline

**Butuh:** FE30 · **PRD:** FR-021, §17

```text
Kerjakan FE31 (Baca data saat offline) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Data terakhir tetap dapat dibaca tanpa koneksi, dengan usia yang jelas.

Kerjakan:
- Pasang Dexie dengan skema berversi. Simpan snapshot minimal: dashboard, kepemilikan, transaksi terbaru, tujuan, rekomendasi terakhir, dan glosarium.
- Enkripsi isi dengan kunci WebCrypto yang tidak dapat diekspor. Jelaskan batas perlindungannya dalam komentar kode dan dokumentasi.
- Hubungkan ke TanStack Query sehingga halaman memakai snapshot saat offline. Tampilkan "Data per [waktu]" dan nonaktifkan aksi yang butuh koneksi beserta alasannya.
- Hapus database lokal saat keluar atau berganti akun. Tangani ruang penyimpanan penuh.

Selesai jika:
- Test migrasi skema dari versi 1 ke 2 tanpa kehilangan data.
- Verifikasi di browser: matikan jaringan, muat ulang, dan buka lima halaman tersebut.
```

<a id="fe32"></a>

## FE32 — Catat transaksi dan jurnal saat offline

**Butuh:** FE31, BE38 · **PRD:** FR-022, §10, §3.2

```text
Kerjakan FE32 (Catat transaksi dan jurnal saat offline) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Catatan yang dibuat offline tidak pernah hilang atau berganda.

Kerjakan:
- Simpan transaksi dan jurnal baru, koreksi, serta pembatalan ke antrean Dexie dengan client operation ID yang tetap.
- Sinkronkan saat koneksi kembali, aplikasi dibuka, dan lewat tombol manual. Gunakan Background Sync bila tersedia. Cegah dua tab menyinkronkan bersamaan. Beri backoff dan batas percobaan.
- Tampilkan status menunggu, gagal, dan konflik pada item serta jumlahnya di app shell. Jangan mencampur angka tertunda ke total tanpa penanda.
- Peringatkan sebelum keluar bila masih ada antrean.
- Kesalahan validasi server mengembalikan item sebagai draft yang dapat diperbaiki.

Selesai jika:
- Test: tutup browser saat antrean berisi, respons hilang setelah server menyimpan, dua tab, dan sesi habis saat offline.
- 100 operasi acak dengan putus koneksi menghasilkan tepat 100 catatan di server.
```

<a id="fe33"></a>

## FE33 — Penyelesaian konflik

**Butuh:** FE32 · **PRD:** FR-023

```text
Kerjakan FE33 (Penyelesaian konflik) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna memilih versi yang benar dengan memahami perbedaannya.

Kerjakan:
- Buat layar konflik yang membandingkan versi perangkat, versi server, dan versi awal per field, dengan selisih yang ditandai.
- Transaksi: pilih salah satu versi atau ubah manual. Tampilkan dampaknya pada kepemilikan. Jurnal: gabungan otomatis ditampilkan sebagai informasi.
- Tangani kasus dihapus di satu sisi dan diubah di sisi lain.
- Konflik yang belum selesai tidak menghalangi sinkronisasi item lain.

Selesai jika:
- Test setiap kombinasi konflik, dan konflik baru yang muncul saat layar terbuka.
```

<a id="be39"></a>

## BE39 — Web Push

**Butuh:** BE22, BE12 · **PRD:** FR-024, §17

```text
Kerjakan BE39 (Web Push) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengingat penting sampai ke perangkat tanpa membocorkan data finansial.

Kerjakan:
- Buat tabel `push_subscriptions` dan preferensi per jenis notifikasi. Semua tidak aktif secara default.
- Kirim dengan VAPID lewat job. Bila kunci belum ada, buat script pembuatnya dan simpan ke `.env` tanpa menampilkan kunci privat.
- Payload hanya memuat kategori umum dan ID. Buat tipe yang tidak memungkinkan nominal, nama produk, atau isi rekomendasi ikut terkirim.
- Terapkan jam tenang WIB dan hapus langganan yang sudah tidak berlaku.

Selesai jika:
- Test memeriksa semua templat notifikasi terhadap daftar data terlarang; langganan 404/410 dihapus.
```

<a id="fe34"></a>

## FE34 — Notifikasi dan preferensinya

**Butuh:** FE30, BE39 · **PRD:** FR-024, §17

```text
Kerjakan FE34 (Notifikasi dan preferensinya) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna memilih pengingat yang diinginkan.

Kerjakan:
- Buat pengaturan notifikasi per jenis dan jam tenang. Izin browser hanya diminta setelah pengguna menekan tombol.
- Tangani izin ditolak, browser tidak mendukung, dan iOS yang belum memasang aplikasi, masing-masing dengan panduan.
- Service worker menampilkan teks umum dan membuka halaman yang tepat setelah login.
- Lengkapi panel notifikasi: tandai dibaca dan tautan ke sumbernya.

Selesai jika:
- Test setiap kondisi izin; klik notifikasi saat sesi habis kembali ke tujuan setelah login.
```

<a id="be40"></a>

## BE40 — Ekspor data

**Butuh:** BE30, BE19 · **PRD:** FR-025, §15

```text
Kerjakan BE40 (Ekspor data) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna dapat membawa seluruh datanya kapan saja.

Kerjakan:
- Buat `POST /v1/privacy/export` dengan `requireRecentAuth` yang menjalankan job, lalu status dan unduhan lewat sesi yang sama.
- Hasil berupa ZIP berisi JSON lengkap berskema versi dan CSV per entitas, termasuk jurnal, sinyal, rekomendasi, keputusan, dan consent. Transaksi memakai format yang dapat diimpor kembali di BE14.
- Lindungi CSV dari formula injection. Berkas kedaluwarsa 24 jam. Tentukan penyimpanan yang bekerja di Vercel dan enkripsi isinya.

Selesai jika:
- Test: impor ulang hasil ekspor ke akun kosong menghasilkan kepemilikan yang sama.
- Test gagal bila tabel milik pengguna yang baru ditambahkan belum masuk ekspor.
```

<a id="be41"></a>

## BE41 — Hapus akun dan retensi data

**Butuh:** BE40 · **PRD:** FR-025, §14, §18, §19

```text
Kerjakan BE41 (Hapus akun dan retensi data) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Penghapusan akun benar-benar menghapus data pribadi, dan data lama dibersihkan sesuai jadwal.

Kerjakan:
- Buat `DELETE /v1/account` dengan `requireRecentAuth`, masa tenggang 7 hari, pembatalan, dan pencabutan semua sesi. Penghapusan akhir berjalan lewat job.
- Trigger immutable saat ini menggagalkan cascade delete, termasuk `ON DELETE SET NULL` pada `audit_events`. Buat fungsi purge khusus di database yang hanya dapat dipanggil role worker dan tidak melemahkan trigger untuk jalur lain.
- Simpan bukti penghapusan minimal tanpa data pribadi.
- Buat job retensi untuk percakapan Assistant, jurnal terhapus, payload sinkronisasi, idempotency, ekspor, dan log pemakaian. Durasi dari `user_settings`.

Selesai jika:
- Integration test: setelah penghapusan, tidak ada baris milik pengguna di tabel mana pun; pengguna lain tidak terpengaruh.
- Trigger immutable tetap menolak UPDATE dan DELETE biasa.
```

<a id="fe35"></a>

## FE35 — Pengaturan: profil, batas investasi, AI, dan keamanan

**Butuh:** FE09, FE26, BE12, BE49 · **PRD:** §11, FR-001, FR-026

```text
Kerjakan FE35 (Pengaturan: profil, batas investasi, AI, dan keamanan) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Semua parameter pribadi dapat dilihat dan diubah beserta riwayatnya.

Kerjakan:
- Kembangkan `/settings`, yang sekarang hanya merangkum dan menautkan, menjadi bagian: Profil finansial, Profil risiko, Batas investasi, AI, Sumber data, dan Keamanan.
- Profil finansial menampilkan versi berlaku, membuat versi baru, dan riwayat dengan perbandingan. Profil risiko memakai ulang kuesioner FE09.
- Batas investasi: eksposur, daftar larangan, dan cash buffer, dengan penjelasan dampaknya.
- AI: saklar AI, pilihan provider dan model dari `/v1/ai/models`, budget bulanan, serta pemakaian per provider. Tampilkan alasan bila model tidak dapat dipilih. Provider baru meminta consent sebelum aktif. Jangan sediakan kolom API key; jelaskan bahwa key diatur di server. Keamanan: passkey, password, MFA, dan sesi aktif.
- Simpan per bagian; peringatkan bila keluar dengan perubahan belum tersimpan.

Selesai jika:
- Test: konflik edit, pencabutan sesi yang sedang dipakai, riwayat baseline, ganti provider, dan provider tanpa key.
```

<a id="fe36"></a>

## FE36 — Pengaturan: privasi, ekspor, dan hapus akun

**Butuh:** FE35, BE41 · **PRD:** FR-025, §18

```text
Kerjakan FE36 (Pengaturan: privasi, ekspor, dan hapus akun) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna mengendalikan persetujuan dan datanya.

Kerjakan:
- Tampilkan setiap consent, versi, waktu, dan akibat pencabutannya. Sediakan cabut dan berikan kembali.
- Atur retensi. Buat alur ekspor: verifikasi ulang, progres, dan unduh.
- Buat hapus akun: jelaskan data yang hilang, tawarkan ekspor, verifikasi ulang, ketik konfirmasi, lalu tampilkan masa tenggang dan pembatalan.
- Setelah terjadwal, hapus data lokal di perangkat.

Selesai jika:
- Test: verifikasi ulang gagal, ekspor kedaluwarsa, dan pembatalan di masa tenggang.
```

<a id="be42"></a>

## BE42 — API kesehatan sistem

**Butuh:** BE20, BE33, BE38 · **PRD:** FR-027, §15

```text
Kerjakan BE42 (API kesehatan sistem) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Kondisi data, job, sinkronisasi, dan AI terlihat di satu tempat.

Kerjakan:
- Buat `GET /v1/data-health` untuk usia dan kualitas per sumber, serta `GET /v1/system-health` untuk job gagal, antrean, konflik, pemakaian AI, dan mode terdegradasi.
- Buat coba lagi untuk job gagal dan pemicu refresh dengan batas frekuensi.
- Tampilkan trace ID dan error code yang aman; jangan menampilkan pesan internal, SQL, atau isi payload.

Selesai jika:
- Test: sumber usang, provider mati, dead letter, budget AI habis, dan respons bebas dari data sensitif.
```

<a id="fe37"></a>

## FE37 — Halaman Kesehatan sistem

**Butuh:** FE06, BE42 · **PRD:** FR-027, §11

```text
Kerjakan FE37 (Halaman Kesehatan sistem) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna tahu apakah data dan layanan dapat dipercaya saat ini.

Kerjakan:
- Kembangkan `/system-health`, yang sekarang hanya mengecek API dan database, dengan status sumber, job, sinkronisasi perangkat dan server, serta AI.
- Setiap masalah menjelaskan dampaknya bagi pengguna dan tindakan yang tersedia.
- Sediakan coba lagi dan salin trace ID.

Selesai jika:
- Test: semua sehat, sebagian terganggu, dan endpoint kesehatan itu sendiri gagal.
```

<a id="fe38"></a>

## FE38 — Glosarium dan penjelasan istilah

**Butuh:** FE22, FE31 · **PRD:** §4, FR-021

```text
Kerjakan FE38 (Glosarium dan penjelasan istilah) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Pengguna belajar istilah investasi di tempat istilah itu muncul.

Kerjakan:
- Buat glosarium Bahasa Indonesia minimal 40 istilah sebagai data bertipe: arti singkat, contoh Rupiah, dan salah paham umum. Cocokkan rumusnya dengan `docs/formulas.md`.
- Buat komponen istilah yang membuka penjelasan lewat klik, sentuh, dan keyboard. Pasang di Portofolio, Bandingkan, Rekomendasi, dan Tujuan.
- Buat `/learn` dengan pencarian. Sertakan dalam cache offline.
- Isi bersifat edukasi dan tidak menyarankan produk.

Selesai jika:
- Test: setiap istilah yang dirujuk komponen tersedia; halaman terbuka saat offline.
```

<a id="be43"></a>

## BE43 — Observability dan analitik produk

**Butuh:** BE33 · **PRD:** §18, §23, §3.2

```text
Kerjakan BE43 (Observability dan analitik produk) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Masalah dapat dilacak dari request sampai rekomendasi tanpa membocorkan data finansial.

Kerjakan:
- Pasang OpenTelemetry dan Sentry pada API, worker, dan web. Aktif hanya bila DSN tersedia. Teruskan trace ID dari browser ke job dan panggilan AI.
- Buat penyaring terpusat yang menghapus body, query, nominal, email, dan isi jurnal dari log, trace, dan error.
- Catat metrik latensi, error, biaya, usia data, job, dan sinkronisasi.
- Buat analitik produk PRD bagian 23 di database sendiri: nama event dan properti dari daftar yang diizinkan, tanpa nominal dan tanpa pihak ketiga.

Selesai jika:
- Test mengirim data finansial contoh melewati setiap jalur dan memastikan tidak ada yang lolos penyaring.
```

<a id="be44"></a>

## BE44 — Pengerasan keamanan

**Butuh:** BE41, BE35, BE39 · **PRD:** §18, §19, §22

```text
Kerjakan BE44 (Pengerasan keamanan) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Risiko keamanan utama didokumentasikan, ditutup, dan diuji.

Kerjakan:
- Tulis `docs/threat-model.md`: aset, batas kepercayaan, ancaman, mitigasi, dan risiko tersisa, termasuk prompt injection dan CSV berbahaya.
- Buat role database dengan hak minimum untuk API dan worker, terpisah dari role migration, serta policy RLS sebagai pertahanan tambahan. Sediakan langkah peralihan yang aman; jangan mengganti koneksi produksi tanpa persetujuan.
- Tinjau semua endpoint untuk otorisasi, validasi, SSRF, kebocoran error, dan batas ukuran. Perbaiki temuan high dan critical.
- Dokumentasikan rotasi setiap secret.
- Tambahkan test CSRF, IDOR, injection, rate limit, sesi, dan kebocoran secret ke CI.

Selesai jika:
- Setiap ancaman tingkat tinggi punya mitigasi dan test yang dirujuk namanya.
```

---

# Fase 6 — Verifikasi dan rilis

<a id="fe39"></a>

## FE39 — Audit aksesibilitas

**Butuh:** FE28, FE33, FE34, FE36, FE37, FE38, FE27, FE19, FE18, FE14 · **PRD:** §18, §26

```text
Kerjakan FE39 (Audit aksesibilitas) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Seluruh aplikasi memenuhi WCAG 2.2 AA.

Kerjakan:
- Jalankan axe pada setiap route dalam kondisi terisi, kosong, dan error. Tambahkan ke test otomatis.
- Uji manual dengan keyboard: onboarding, transaksi, impor, rekomendasi, keputusan, dan konflik. Periksa urutan fokus, jebakan fokus, dan pengumuman live region.
- Uji zoom 200%, lebar 320 px, teks diperbesar, reduced motion, dan forced colors.
- Perbaiki seluruh temuan. Catat hasil di `docs/accessibility-report.md`, termasuk hal yang belum diuji dengan screen reader sungguhan.

Selesai jika:
- Tidak ada pelanggaran axe serius atau kritis pada semua route.
```

<a id="fe40"></a>

## FE40 — Performa dan keamanan browser

**Butuh:** FE39 · **PRD:** §3.2, §18

```text
Kerjakan FE40 (Performa dan keamanan browser) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Dashboard cepat di ponsel dan browser menolak skrip yang tidak dikenal.

Kerjakan:
- Ukur dulu build produksi dengan simulasi 4G dan ponsel menengah. Simpan angka awal.
- Kurangi JavaScript: tinjau batas client component, muat grafik saat dibutuhkan, dan kecilkan aset. Tetapkan batas ukuran bundle di CI.
- Terapkan CSP ketat berbasis nonce atau hash, HSTS, Permissions-Policy, dan frame-ancestors di Next.js. Uji dengan service worker aktif.
- Hilangkan layout shift saat data dimuat.

Selesai jika:
- LCP dashboard di bawah 2,5 detik pada profil uji tersebut; laporkan angka sebelum dan sesudah.
- Tidak ada pelanggaran CSP pada semua route.
```

<a id="be45"></a>

## BE45 — Backtest dan kalibrasi kebijakan

**Butuh:** BE34, BE20 · **PRD:** §8.2, §22, §24

```text
Kerjakan BE45 (Backtest dan kalibrasi kebijakan) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Bobot rekomendasi diuji dengan data masa lalu tanpa mengintip masa depan.

Kerjakan:
- Buat alat walk-forward di `packages/domain` atau `packages/backtest` yang memakai pipeline yang sama. Akses data hanya lewat pembacaan pada titik waktu; data setelahnya menghasilkan error.
- Sertakan instrumen yang sudah tidak aktif. Bandingkan dengan pembanding sederhana: menabung di pasar uang dan alokasi tetap.
- Laporkan kesesuaian profil, kepatuhan batas, drawdown, biaya, dan stabilitas peringkat. Return bukan satu-satunya ukuran.
- Uji kepekaan bobot. Usulan bobot baru menjadi versi kebijakan nonaktif; aktivasi menunggu keputusan pemilik.
- Nyatakan batas kesimpulan bila datanya sedikit atau sintetis.

Selesai jika:
- Test menyuntikkan data masa depan dan memastikan backtest menolaknya.
```

<a id="be46"></a>

## BE46 — Performa dan ketahanan API

**Butuh:** BE42, BE43, BE44 · **PRD:** §18

```text
Kerjakan BE46 (Performa dan ketahanan API) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: API memenuhi target kecepatan dengan data beberapa tahun.

Kerjakan:
- Isi database uji dengan 5 tahun transaksi (5.000) dan harga harian 200 instrumen.
- Ukur p95 setiap endpoint non-AI. Perbaiki query N+1, indeks, dan perhitungan ulang. `getLatestMarketSnapshots` saat ini mengambil seluruh riwayat lalu menyaring di memori; pindahkan ke SQL.
- Uji provider mati, database lambat, dan AI terganggu. Pastikan mode terdegradasi menampilkan snapshot lama dengan tanda.
- Tambahkan uji performa ringan yang dapat diulang.

Selesai jika:
- p95 di bawah 800 ms pada data tersebut; laporkan tabel sebelum dan sesudah.
```

<a id="fe41"></a>

## FE41 — Uji end-to-end

**Butuh:** FE40 · **PRD:** §22, §26

```text
Kerjakan FE41 (Uji end-to-end) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Alur utama terbukti berfungsi dari browser sampai database.

Kerjakan:
- Pasang Playwright dengan API nyata, PostgreSQL uji, dan AI palsu. Viewport: desktop, Android, dan iPhone (WebKit).
- Alur: daftar → onboarding → impor CSV → isi harga → rekomendasi → keputusan → tinjauan.
- Alur offline: catat transaksi, tutup, buka, sambung, sinkron, dan konflik.
- Alur kegagalan: AI mati, data usang, sesi habis, dan budget AI habis. Alur ekspor dan hapus akun.
- Jalankan di CI dengan trace dan screenshot saat gagal. Jangan menutupi test yang tidak stabil dengan retry berlebihan.

Selesai jika:
- Seluruh suite lulus tiga kali berturut-turut.
```

<a id="be47"></a>

## BE47 — Siapkan deployment

**Butuh:** BE46, BE06, FE05 · **PRD:** §12, §18, §24

```text
Kerjakan BE47 (Siapkan deployment) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Web dan API siap dijalankan di Vercel dengan konfigurasi yang aman.

Kerjakan:
- Baca dokumentasi Vercel terkini untuk Next.js dan Express. Konfigurasikan dua project dari monorepo, region Singapore, dan durasi fungsi. Pisahkan `createApp` dari `listen` bila diperlukan.
- Pastikan rewrites, cookie, SSE, trust proxy, dan jadwal QStash bekerja pada domain preview dan produksi. Preview tidak boleh memakai database produksi.
- Buat langkah migration yang berjalan sebelum rilis dan rencana rollback.
- Buat `docs/deployment.md` berisi daftar variabel per project dan smoke test setelah rilis.
- Jangan melakukan deploy atau mengubah layanan luar sebelum saya menyetujuinya. Siapkan semuanya, lalu minta satu persetujuan beserta daftar tindakan dan kredensial yang dibutuhkan.

Selesai jika:
- Build kedua project berhasil dengan pengaturan produksi secara lokal, dan smoke test lulus terhadap build itu.
```

<a id="be48"></a>

## BE48 — Backup, pemulihan, dan runbook

**Butuh:** BE47 · **PRD:** §18, §26

```text
Kerjakan BE48 (Backup, pemulihan, dan runbook) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Data dapat dipulihkan dan setiap gangguan umum punya langkah penanganan.

Kerjakan:
- Periksa kemampuan backup paket Supabase yang dipakai. Buat script backup terenkripsi dan script pemulihan.
- Latih pemulihan ke database lokal: bandingkan jumlah baris, total portofolio, dan rekonstruksi rekomendasi. Catat RPO dan RTO hasil uji.
- Tulis runbook di `docs/runbooks/`: provider gagal, data usang, provider AI terganggu, job macet, penghapusan akun, secret bocor, dan rollback rilis. Setiap runbook berisi gejala, pemeriksaan, tindakan, dan verifikasi.
- Jalankan perintah di setiap runbook secara lokal untuk memastikan benar.

Selesai jika:
- Pemulihan terbukti menghasilkan data yang identik.
```

<a id="fe42"></a>

## FE42 — Verifikasi akhir MVP

**Butuh:** FE41, BE48, BE45 · **PRD:** §3.2, §9, §26

```text
Kerjakan FE42 (Verifikasi akhir MVP) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Setiap syarat selesai MVP dibuktikan, bukan diasumsikan.

Kerjakan:
- Periksa FR-001 sampai FR-027, US-01 sampai US-04, dan Definition of Done PRD bagian 26. Untuk masing-masing, jalankan atau rujuk bukti yang nyata: test, perintah, atau screenshot.
- Coba aplikasi sebagai pengguna baru dari awal sampai keputusan pertama, di ponsel dan desktop. Perbaiki hambatan yang ditemukan.
- Pastikan tidak ada data contoh, tombol tanpa fungsi, tautan mati, atau TODO yang tersisa.
- Perbaiki kekurangan kecil langsung. Kekurangan besar ditulis sebagai task baru di `TASK.md`.
- Tulis hasil di `docs/mvp-verification.md` dan perbarui README.

Selesai jika:
- Semua syarat Must berstatus terbukti, atau tercatat jelas sebagai belum terpenuhi beserta alasannya.
```

---

# Fase 7 — Dari komputer uji ke pemakaian sungguhan

<a id="be51"></a>

## BE51 — Jalankan di Supabase dan Vercel

**Butuh:** FE42 · **PRD:** §12, §18, §24

```text
Kerjakan BE51 (Jalankan di Supabase dan Vercel) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Iuno berjalan di alamatnya sendiri, dengan database yang terlindungi dan cadangan yang bisa dipulihkan.

Kerjakan:
- Ikuti `docs/deployment.md`. Minta satu persetujuan beserta daftar tindakan dan kredensial sebelum mengubah layanan luar apa pun.
- Buat cadangan dulu (`pnpm db:create-backup-key`, `pnpm db:backup`), lalu terapkan migration yang menunggu dan alihkan API serta job ke login database mereka (`docs/database-roles.md`).
- Siapkan project Vercel untuk web dan API, project Supabase terpisah untuk preview, Redis, QStash, dan secret di environment GitHub.
- Rilis ke preview, jalankan uji asap, lalu rilis ke produksi. Pastikan workflow GitHub benar-benar berjalan.
- Pulihkan satu cadangan ke project Supabase kosong dan catat lamanya di `docs/backup.md`.

Selesai jika:
- Uji asap lulus di produksi, dan pemilik bisa masuk serta mencatat satu transaksi di sana.
- Status `[~]` yang hanya menunggu migration diperbarui.
```

<a id="be52"></a>

## BE52 — Nilai model AI sungguhan

**Butuh:** FE42 · **PRD:** FR-014, §16, §22, US-02

```text
Kerjakan BE52 (Nilai model AI sungguhan) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Setidaknya satu model terbukti cukup baik untuk menulis penjelasan dan menjawab Assistant.

Kerjakan:
- Butuh key salah satu penyedia di `.env`. Hitung dan laporkan perkiraan biayanya, lalu minta persetujuan sebelum menjalankan `pnpm ai:eval:live`.
- Jalankan evaluasi untuk rekomendasi dan Assistant. Kalau gagal, perbaiki prompt atau validatornya, bukan batas kelulusannya.
- Ukur p75 lamanya sebuah analisis dan bandingkan dengan 20 detik.
- Baca sendiri beberapa jawaban: apakah US-02 terjawab, dan apakah bahasanya bisa dipahami pemula?

Selesai jika:
- Satu model lulus gerbang, hasilnya disimpan di repository, dan FR-014, US-02, serta DoD-4 di `docs/mvp-verification.md` diperbarui.
```

<a id="fe44"></a>

## FE44 — Uji di ponsel, Safari, dan pembaca layar sungguhan

**Butuh:** BE51 · **PRD:** §17, §18, §26

```text
Kerjakan FE44 (Uji di ponsel, Safari, dan pembaca layar sungguhan) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Yang hanya terbukti di simulasi juga terbukti di perangkat yang dipakai orang.

Kerjakan:
- Buat lembar uji singkat yang bisa diikuti pemilik di Android dan iPhone: pasang ke layar utama, masuk dengan passkey, catat transaksi dalam mode pesawat lalu sambungkan, terima notifikasi, dan baca rekomendasi dengan huruf besar.
- Ikuti urutan pembaca layar di `docs/accessibility-report.md` dengan TalkBack dan VoiceOver.
- Perbaiki yang ditemukan, dan tambahkan test bila bisa ditiru.

Selesai jika:
- Hasil per perangkat tercatat, dan FR-024 serta DoD-6 di `docs/mvp-verification.md` diperbarui.
```

<a id="be53"></a>

## BE53 — Ukur pemakaian sungguhan

**Butuh:** BE51 · **PRD:** §3.2, §23

```text
Kerjakan BE53 (Ukur pemakaian sungguhan) di TASK.md. Baca dan ikuti bagian Aturan Kerja.

Tujuan: Sasaran PRD 3.2 yang butuh pengguna punya angka dari pemakaian, bukan dari simulasi.

Kerjakan:
- Setelah dipakai minimal dua minggu, hitung sesi tanpa crash, p75 Ringkasan, dan lama analisis AI dari telemetry yang sudah ada (`docs/observability.md`).
- Bandingkan dengan sasarannya. Perbaiki penyebab terbesar kalau ada yang belum tercapai.

Selesai jika:
- Tabel "Sasaran enam bulan" di `docs/mvp-verification.md` berisi angka dari produksi.
```

---

# Cakupan PRD

Setiap persyaratan fungsional PRD punya minimal satu task.

| Persyaratan | Task |
|---|---|
| FR-001 Profil finansial berversi | BE09, FE08, FE35 |
| FR-002 Risk assessment | BE10, FE09 |
| FR-003 Goal buckets | BE11, FE10, FE11 |
| FR-004 Transaction ledger | BE01, BE03, BE13, FE13 |
| FR-005 CSV import | BE14, BE15, FE14 |
| FR-006 Holdings engine | BE01, BE03, BE13, FE12, BE21 |
| FR-007 Instrument catalog | BE16, FE15 |
| FR-008 Market snapshot | BE17, BE50, FE16 |
| FR-009 Watchlist | FE16, BE22, FE18 |
| FR-010 Recommendation request | BE12, BE28, FE20 |
| FR-011 Eligibility engine | BE24 |
| FR-012 Quant scoring | BE23, BE25 |
| FR-013 Nominal optimizer | BE26 |
| FR-014 AI explanation | BE31, BE33 |
| FR-015 Numeric grounding | BE32 |
| FR-016 Recommendation detail | FE03, BE28, FE22 |
| FR-017 Decision log | BE30, FE23, FE24 |
| FR-018 Outcome review | BE37, FE28 |
| FR-019 Behavior insights | BE36, FE28 |
| FR-020 Scenario analysis | BE27, FE27 |
| FR-021 Offline read | FE31, FE38 |
| FR-022 Offline writes | BE05, BE38, FE32 |
| FR-023 Conflict resolution | BE05, BE38, FE33 |
| FR-024 Push notifications | BE39, FE34 |
| FR-025 Export/delete | BE40, BE41, FE36 |
| FR-026 Audit trail | BE04, FE35 |
| FR-027 Admin health | BE42, FE37 |
