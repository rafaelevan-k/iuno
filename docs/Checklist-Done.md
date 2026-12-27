# Iuno Investment Assistant — Development Checklist

> Terakhir diperbarui: 3 Agustus 2026  
> Acuan utama: `docs/Iuno_Investment_Assistant_PRD_v1.0.md`  
> Frontend aktif: `apps/web/`

Dokumen ini adalah handoff lintas sesi. Gunakan sebagai sumber status pekerjaan, tetapi tetap verifikasi implementasi aktual sebelum mengubah checkbox.

## Arti Status

- `[x]` Selesai dan sudah diverifikasi sesuai lingkup yang ditulis.
- `[ ]` Belum dikerjakan atau belum selesai.
- `[~]` Prototype/parsial; UI mungkin sudah terlihat tetapi belum terhubung ke data atau alur produksi.
- `[!]` Membutuhkan keputusan pemilik produk, akses eksternal, kajian legal, atau dependensi lain.

## Kondisi Proyek Saat Ini

- Frontend Next.js berada di workspace `apps/web` dalam monorepo pnpm + Turborepo.
- Dashboard, Portofolio, Jelajahi, Tujuan, Rekomendasi, Assistant, Jurnal, Pengaturan, dan Kesehatan sistem membaca API.
- Backend Express sudah terhubung ke Supabase melalui repository Portofolio, lifecycle koneksi, graceful shutdown, dan identitas owner yang dikonfigurasi server. Autentikasi end-user, market data nyata, dan integrasi OpenAI belum tersedia.
- Shared API contracts, DTO types, dan dokumen OpenAPI 3.1 tersedia di `packages/contracts`.
- Supabase MCP dan runtime Express terverifikasi ke project `your-project-ref`; migration core serta perbaikan audit actor fallback sudah diterapkan dan CRUD read path berhasil diuji dari API lokal.
- API memiliki environment validation, security headers, CORS allowlist, per-instance rate limit, dan request ID. Log, trace, metrik, dan laporan galat lewat satu penyaring di `packages/telemetry` (`docs/observability.md`).
- Tidak ada transaksi otomatis. Seluruh fitur saat ini adalah decision-support/prototype UI.
- Production build dan lint terakhir berhasil pada 3 Agustus 2026.

---

## A. Pekerjaan yang Sudah Selesai

### A1. Pemahaman Produk dan Arah Desain

- [x] Membaca dan memetakan PRD v1.0.
- [x] Menetapkan produk sebagai personal decision-support, bukan penasihat investasi atau auto-trading.
- [x] Menjadikan nominal feasibility, data freshness, evidence, confidence, dan no-buy state sebagai elemen utama UI.
- [x] Menetapkan palet inti Iuno: biru, putih, dan hitam.
- [x] Menetapkan tema visual “cahaya bulan yang menyinari malam hari”.
- [x] Membuat elemen identitas `lunar allocation orbit` sebagai signature visual.
- [x] Menggunakan tipografi editorial untuk keputusan dan utility typography untuk data.

### A2. Application Shell dan Information Architecture

- [x] Membuat shared product layout melalui App Router route group `app/(product)`.
- [x] Membuat sidebar desktop.
- [x] Membuat topbar dan action area.
- [x] Membuat drawer navigation pada tablet/mobile.
- [x] Membuat bottom navigation untuk mobile.
- [x] Membuat status freshness/sinkronisasi di application shell.
- [x] Membuat struktur navigasi terpisah di `lib/navigation.ts`.
- [x] Menyediakan route sesuai IA PRD:
  - [x] `/`
  - [x] `/onboarding`
  - [x] `/dashboard`
  - [x] `/portfolio`
  - [x] `/explore`
  - [x] `/assistant`
  - [x] `/recommendations/[id]`
  - [x] `/behavior`
  - [x] `/goals`
  - [x] `/settings`
  - [x] `/system-health`

### A3. Dashboard Frontend

- [x] Membuat greeting dan status data EOD.
- [x] Membuat kartu nilai portofolio.
- [x] Membuat kontrol tampil/sembunyikan saldo.
- [x] Membuat grafik perubahan portofolio berbasis SVG.
- [x] Membuat pemilih periode grafik.
- [x] Membuat visualisasi lunar allocation orbit.
- [x] Membuat allocation legend dan allocation drift status.
- [x] Membuat latest decision brief dengan action `ACCUMULATE_CASH`.
- [x] Menampilkan nominal tersedia, gap minimum, confidence, dan review date.
- [x] Menampilkan calculated fact/evidence badges.
- [x] Membuat goal progress card.
- [x] Membuat contribution rhythm/streak card.
- [x] Membuat holdings snapshot.
- [x] Menampilkan disclaimer decision-support.
- [x] Memisahkan mock data dari komponen dashboard.

### A4. Onboarding Prototype

- [x] Membuat tampilan multi-step onboarding.
- [x] Membuat step consent/disclaimer.
- [x] Membuat step financial baseline.
- [x] Membuat step risk profile.
- [x] Membuat step goal setup.
- [x] Membuat step portfolio CSV/manual setup.
- [x] Membuat navigasi antar-step di sisi client.

### A5. Assistant dan Recommendation Prototype

- [x] Membuat empty state dan suggested prompts untuk Assistant.
- [x] Membuat input pertanyaan dan respons analisis contoh.
- [x] Menampilkan konteks yang digunakan oleh analisis.
- [x] Menampilkan fakta, inferensi awal, dan larangan transaksi otomatis.
- [x] Membuat dynamic recommendation detail route.
- [x] Menampilkan action, nominal plan, confidence, dan data as-of.
- [x] Menampilkan evidence fact IDs.
- [x] Menampilkan invalidation/change triggers.
- [x] Menampilkan risiko dan asumsi.
- [x] Menampilkan metadata audit versi snapshot, policy, formula, model, prompt, dan validator.

### A6. Prototype Modul Domain

- [x] Membuat reusable module page pattern.
- [x] Membuat halaman prototype Portfolio.
- [x] Membuat halaman prototype Explore.
- [x] Membuat halaman prototype Goals.
- [x] Membuat halaman prototype Journal & Behavior.
- [x] Membuat halaman prototype Settings.
- [x] Membuat halaman prototype System Health.

### A7. PWA dan Project Foundation

- [x] Membuat `manifest.ts`.
- [x] Menetapkan standalone display, start URL, theme color, dan background color.
- [x] Membuat SVG app icon dengan identitas bulan sabit Iuno.
- [x] Menambahkan Apple Web App metadata dasar.
- [x] Menghilangkan dependensi runtime/build terhadap Google Fonts.
- [x] Membuat font stack lokal agar build deterministik.
- [x] Memperbarui README dengan struktur frontend dan cara menjalankan aplikasi.

### A8. Quality Verification yang Sudah Dilakukan

- [x] `npm run lint` berhasil.
- [x] `npm run build` berhasil.
- [x] TypeScript production type-check berhasil.
- [x] Seluruh route berhasil ditemukan oleh Next.js build.
- [x] QA visual dashboard desktop dilakukan.
- [x] QA visual dashboard mobile dilakukan.
- [x] QA visual onboarding desktop dilakukan.
- [x] Perbaikan overflow greeting pada viewport sempit dilakukan.
- [x] Reduced-motion rule dasar tersedia.
- [x] Global visible focus style tersedia.

---

## B. Sudah Ada, tetapi Masih Prototype/Parsial

Bagian ini tidak boleh dianggap production-ready.

- [x] Landing page terhubung ke akun: pengunjung ditawari masuk, pemilik langsung ke Ringkasan.
- [x] Dashboard sepenuhnya memakai data nyata; setiap bagian punya state memuat, gagal, dan kosong sendiri (FE25).
- [x] Grafik portofolio interaktif memakai data kinerja harian dari API dan Recharts.
- [x] Onboarding tersimpan di server, dapat dilanjutkan, dan dapat diselesaikan; semua langkahnya memakai data nyata (FE07–FE10).
- [x] Consent checkbox memblokir kelanjutan onboarding (FE07).
- [x] Risk profile di onboarding dihitung dari jawaban pengguna (BE10, FE09).
- [x] CSV import: preview, mapping, validation, deduplication, commit, dan rollback (BE14, BE15), beserta halamannya (FE14).
- [x] Assistant menjawab lewat API dengan bukti yang bisa dibuka; simulasinya sudah dihapus (BE35, FE26). Belum dicoba dengan penyedia AI sungguhan karena belum ada API key.
- [x] Recommendation detail berasal dari pipeline yang tervalidasi (BE28, FE22).
- [x] Semua halaman memakai data nyata, termasuk Kesehatan sistem (FE37).
- [x] Setiap tombol berfungsi dan setiap tautan ada tujuannya; hasil pemeriksaannya di `docs/mvp-verification.md` (FE42).
- [x] PWA manifest lengkap dan memenuhi kriteria pemasangan Chrome/Edge.
- [x] PNG 192x192, 512x512, maskable 512x512, dan apple-touch-icon 180x180 tersedia.
- [~] Responsive styling tersedia, tetapi belum diuji pada matriks perangkat Android/iOS yang lengkap.
- [~] Audit WCAG 2.2 AA selesai dengan axe, keyboard, zoom, dan forced colors (FE39); belum dengan pembaca layar sungguhan.

---

## C. Prioritas Berikutnya — Frontend

### C0. Housekeeping Sebelum Melanjutkan

- [x] Periksa `git status` dan pastikan perubahan foundation tidak menimpa pekerjaan lain.
- [ ] Review visual bersama pemilik produk dan catat revisi yang diinginkan.
- [x] Commit frontend foundation secara terpisah dan terarah.
- [x] Pindahkan `iuno-interface/` menjadi `apps/web` saat scaffold monorepo dibuat.
- [x] Tambahkan `.env.example` untuk konfigurasi frontend yang aman. Satu berkas di root untuk web dan API.

### C1. Design System dan Shared UI — P0

- [x] Ekstrak color, typography, spacing, radius, shadow, dan motion menjadi design tokens global.
- [x] Buat primitive `Button`, `IconButton`, `Card`, `Badge`, `Input`, `Select`, `Checkbox`, `Dialog`, `Drawer`, `Tabs`, dan `Toast`.
- [x] Buat status component untuk fresh, stale, offline, pending sync, conflict, invalid, dan insufficient data.
- [x] Buat reusable currency, percentage, date/time, confidence, dan source/freshness display.
- [x] Buat skeleton/loading state per route.
- [x] Buat error boundary dan retry UI per route.
- [x] Buat empty state yang memberikan action jelas.
- [x] Buat global not-found page sesuai identitas Iuno.
- [~] Hilangkan duplikasi CSS dan tetapkan aturan responsive breakpoint yang konsisten. Breakpoint sudah satu aturan; duplikasi antar halaman hilang saat halaman memakai komponen dasar.
- [x] Tentukan apakah shadcn/ui akan digunakan sesuai rekomendasi PRD. Digunakan, dengan tema dari token global.

### C2. Data Layer Frontend — P0

- [x] Tambahkan TanStack Query untuk server state.
- [x] Tambahkan Zustand hanya untuk state UI lokal yang benar-benar lintas komponen. Ternyata tidak dibutuhkan, jadi tidak dipasang.
- [x] Buat typed REST client.
- [x] Buat query key factory per domain.
- [x] Buat adapter dari API DTO ke view model. Tidak dibutuhkan: web memakai bentuk dari `packages/contracts` langsung.
- [x] Implementasikan problem+json error mapping.
- [x] Implementasikan cursor pagination helper.
- [x] Implementasikan Idempotency-Key pada seluruh mutasi.
- [x] Buat mock API layer/MSW agar UI dapat dikembangkan sebelum backend selesai.
- [x] Ganti `lib/mock-data.ts` dengan query hooks. Berkasnya sudah dihapus (FE25).

### C3. Authentication dan Session UI — P0

- [x] Pilih Better Auth/Auth.js/Clerk sesuai keputusan arsitektur. Better Auth.
- [x] Buat halaman masuk.
- [x] Buat passkey/OAuth flow. Halaman masuk (FE05); passkey didaftarkan di `/settings/security` (FE35).
- [x] Buat MFA optional flow. Halaman kode (FE05); TOTP dan kode cadangan diatur di `/settings/security` (FE35).
- [x] Buat loading dan expired-session state.
- [x] Lindungi seluruh route produk.
- [x] Buat session management UI. Ada di `/settings/security` (FE35).
- [x] Pastikan token jangka panjang/API key tidak disimpan di browser.

### C4. Onboarding Production Flow — P0

- [x] Buat state machine/form flow yang dapat dipulihkan (BE12, FE07).
- [x] Tambahkan validasi field dan error message spesifik (FE08–FE10).
- [x] Wajibkan privacy notice dan disclaimer sebelum lanjut (BE12, FE07).
- [~] Tambahkan pemilihan currency IDR dan timezone Asia/Jakarta. Keduanya tetap dan tidak bisa dipilih; pilihan lain belum dibutuhkan.
- [x] Implementasikan financial baseline lengkap: income, expense, debt, emergency fund, budget, dan liquidity need (BE09, FE08).
- [x] Tampilkan effective date dan histori perubahan baseline. Ada di `/settings/finances` (FE08, FE35).
- [x] Implementasikan risk questionnaire lengkap (BE10, FE09).
- [x] Hitung capacity, willingness, knowledge, loss tolerance, dan horizon secara terpisah.
- [x] Gunakan nilai terendah capacity/willingness sebagai default risk limit.
- [x] Implementasikan goal creation dengan target, tanggal, prioritas, dan likuiditas. API (BE11) dan form di onboarding (FE10) selesai.
- [x] Implementasikan pilihan manual entry (FE10) atau CSV import (FE14).
- [x] Simpan progress onboarding dan resume state (BE12, FE07).
- [x] Buat confirmation summary sebelum onboarding selesai (FE10).

### C5. Portfolio Core — P0

- [x] Implementasikan transaction ledger.
- [x] Buat tambah/edit/void transaksi buy, sell, subscription, redemption, dividend, coupon, fee, tax, dan cash.
- [x] Preview CSV tersedia di API (BE14) dan halaman unggahnya (FE14).
- [x] Pemetaan kolom dan penyimpanannya per sumber tersedia di API (BE14) dan halamannya (FE14).
- [x] Buat validation error table: alasan per baris, bisa disaring dan diunduh (FE14).
- [x] Dugaan duplikat terhadap ledger dan di dalam file tersedia di API (BE14) dan halamannya (FE14).
- [x] Commit dan rollback impor tersedia di API (BE15) dan halamannya (FE14).
- [x] Holdings table memakai data ledger production dan empty/error state, dengan sorting, filter kelas aset, serta detail instrumen (FE12). Semua kepemilikan tampil sekaligus, tanpa pagination.
- [x] Quantity, cost basis, average cost, value, realized/unrealized P&L, serta income, fee, dan tax terpisah tersedia di API (BE13) dan UI (FE12).
- [x] Allocation breakdown tersedia di portfolio summary API dan orbit Ringkasan; target drift tersedia di API (BE13), Portofolio, dan orbit Ringkasan (FE12).
- [x] Buat performance chart multi-periode.
- [x] Sediakan tabel alternatif untuk setiap chart.
- [x] Riwayat transaksi berhalaman dengan filter dan pencarian, drawer read-only dengan jejak audit, dialog tambah/koreksi, serta konfirmasi void (BE13, FE13).

### C6. Goals — P0

- [x] Implementasikan CRUD goal bucket. API (BE11) dan halaman Tujuan (FE11) selesai.
- [x] Implementasikan target nominal, date, priority, liquidity need, dan target allocation. API (BE11) dan form (FE10, FE11) selesai.
- [x] Hitung required monthly contribution.
- [x] Tampilkan progress versus plan: dana terkumpul terhadap target, dan kontribusi yang masih dibutuhkan sampai tanggalnya (FE11).
- [x] Tampilkan goal risk mismatch. API (BE11), onboarding (FE10), dan halaman Tujuan (FE11) selesai.
- [x] Tampilkan dampak perubahan kontribusi atau target date. API simulasi (BE11) dan dialog simulasi (FE11) selesai.
- [x] Hubungkan goal ke recommendation request (FE20).

### C7. Explore dan Watchlist — P0/P1

- [x] Buat katalog instrumen dengan filtering asset class. API (BE16) dan halaman Jelajahi (FE15).
- [ ] Tambahkan filter minimum buy, fee, risk, horizon, liquidity, issuer/manager, dan quality status. Minimum, risiko, jangka waktu, dan status harga selesai (FE15); penerbit lewat pencarian. Biaya dan likuiditas belum.
- [ ] Tampilkan source, as-of, received-at, dan freshness pada setiap instrumen. Semua kecuali received-at sudah tampil (FE15).
- [x] Buat instrument detail page dengan riwayat harga, input harga, dan impor CSV harga (FE16).
- [x] Buat compare flow untuk instrumen sekelas/horizon sepadan.
- [x] Buat watchlist CRUD (BE22, FE18).
- [x] Buat target/alert dan alasan pemantauan (BE22, FE18).
- [x] Buat stale-data dan insufficient-data states (FE15).

### C8. Recommendation Request dan Progress — P0

- [x] Buat form recommendation request: goal, nominal, horizon, asset class, dan constraints.
- [x] Validasi nominal terhadap budget dan free cash.
- [x] Tampilkan eligibility gate progress (FE21).
- [x] Tampilkan quantitative scoring progress (FE21).
- [x] Tampilkan nominal optimizer progress (FE21).
- [x] Tampilkan AI synthesis dan validator progress (FE21).
- [x] Implementasikan SSE client dengan polling fallback (FE21).
- [x] Buat retry, timeout, cancel, failed-job, dan degraded-mode UI (FE21, FE37).
- [x] Pastikan no-buy state terlihat sebagai hasil valid, bukan error (FE22).

### C9. Recommendation Detail Production — P0

- [x] Render action enum secara konsisten: CONSIDER_BUY, HOLD, WATCH, ACCUMULATE_CASH, REVIEW, dan INSUFFICIENT_DATA.
- [x] Render nominal allocation, units/lots, fee, dan remaining cash.
- [x] Render reasons dan risks beserta evidence fact IDs.
- [x] Render confidence beserta alasan completeness/freshness.
- [~] Render assumptions yang dapat dikonfirmasi pengguna. Asumsinya tampil dan menyebut asalnya; mengubahnya lewat pengaturan atau permintaan baru, tidak langsung di sana.
- [x] Render maksimal tiga alternatives yang lolos eligibility.
- [x] Render invalidation triggers.
- [x] Render sumber dan data-as-of terlengkap.
- [x] Render component score breakdown dan raw metrics.
- [x] Render policy/formula/prompt/model/schema versions.
- [x] Buat decision action: accept, reject, atau defer.
- [x] Catat nominal aktual, alasan, dan optional emotion tag.
- [x] Wajib tampilkan human confirmation dan disclaimer pada titik keputusan.

### C10. Assistant Production — P1

- [x] Hubungkan Assistant ke backend recommendation/analysis API.
- [x] Kirim hanya konteks yang dipilih/diperlukan.
- [x] Tampilkan progress streaming tanpa mengarang hasil sementara.
- [x] Pisahkan fakta, inferensi, asumsi, dan pertanyaan lanjutan.
- [x] Tampilkan citation/evidence references.
- [x] Tampilkan insufficient-data response dengan action perbaikan.
- [x] Tambahkan consent sebelum mengirim behavior journal ke AI.
- [x] Buat history analisis sesuai retention policy.
- [x] Buat cost estimate/usage hint dari konfigurasi, bukan hard-coded price.

### C11. Behavior dan Journal — P1

- [x] Implementasikan journal CRUD dan offline draft. Draf dan entri yang disimpan tanpa koneksi terenkripsi di perangkat.
- [x] Buat field thesis, emotion, expectation, dan review date.
- [x] Implementasikan decision/outcome review. API, jadwal, dan notifikasinya selesai (BE37, `docs/reviews.md`).
- [x] Tampilkan FOMO, loss aversion, recency bias, risk drift, dan budget drift sebagai sinyal—bukan diagnosis. Deteksi dan pengaruhnya selesai (`docs/behavior.md`).
- [x] Tampilkan evidence dan confidence setiap behavior signal. API selesai (BE36).
- [x] Berikan correction, disable, dan delete controls. API selesai (BE36).
- [x] Catat correction ke audit trail.
- [x] Tampilkan process adherence, bukan hanya return hasil. Nilai proses dihitung terpisah dari return (BE37).

### C12. Settings, Privacy, dan Account Control — P0/P1

- [x] Implementasikan profile settings dan histori versi (FE35).
- [x] Implementasikan privacy consent settings. Ada di `/settings/privacy` (BE12, FE36).
- [x] Implementasikan data-source settings. Ada di `/settings/data-sources` (FE35).
- [x] Implementasikan AI monthly budget dan usage limit UI. Ada di `/settings/ai` (FE35).
- [x] Implementasikan notification preferences. Ada di `/settings/notifications`; aturannya di `docs/notifications.md`.
- [x] Implementasikan JSON/CSV export request flow. Ada di `/settings/privacy` (BE40, FE36, `docs/export.md`).
- [x] Implementasikan account deletion dengan re-auth dan grace period. Ada di `/settings/privacy/delete-account` (BE41, FE36, `docs/account-deletion.md`).
- [x] Buat sensitive-action confirmation dialog yang jelas. Mencabut izin dan mengeluarkan perangkat dikonfirmasi dulu; hapus akun meminta kata yang diketik (FE35, FE36).

### C13. System Health — P1

- [x] Hubungkan data-health endpoint (BE42, FE37, `docs/health.md`).
- [x] Tampilkan feed freshness per provider.
- [x] Tampilkan quality status, stale source, dan provider outage.
- [x] Tampilkan sync queue dan conflict count. Halaman Sinkronisasi dan jumlahnya di kerangka aplikasi.
- [x] Tampilkan failed/retrying jobs, dengan coba lagi.
- [x] Tampilkan AI usage dan cost.
- [x] Tampilkan OpenAI outage/degraded mode.
- [x] Tampilkan trace ID yang aman untuk troubleshooting.

### C14. PWA dan Offline — P0/P1

- [x] Buat PNG icon 192x192.
- [x] Buat PNG icon 512x512.
- [x] Buat maskable PNG icon.
- [x] Tambahkan service worker. Ditulis sendiri, alasannya di `docs/offline.md`.
- [x] Precache app shell.
- [x] Terapkan stale-while-revalidate untuk katalog non-sensitif.
- [x] Terapkan network-first untuk portfolio dan recommendation. Salinannya hanya dipakai saat server tidak bisa dihubungi, dan disimpan terenkripsi di IndexedDB, bukan Cache Storage.
- [x] Tambahkan IndexedDB/Dexie.
- [x] Simpan snapshot minimum untuk offline read.
- [x] Simpan transaction/journal draft offline. Transaksi dan jurnal yang disimpan tanpa koneksi masuk ke antrean terenkripsi.
- [x] Buat idempotent sync queue. Sisi server di `docs/sync.md`, sisi perangkat di `docs/offline.md`.
- [x] Buat retry with backoff.
- [x] Buat pending-sync indicators.
- [x] Buat conflict resolution UI. Aturannya di `docs/sync.md`.
- [x] Buat service-worker update prompt.
- [x] Buat IndexedDB schema migration strategy dan tests.
- [x] Buat iOS Add to Home Screen guidance.
- [x] Pastikan push notification tidak menampilkan data finansial sensitif. Test memeriksa kalimatnya dan yang ditampilkan service worker.

### C15. Accessibility, Performance, dan UX Quality — P0

- [~] Audit WCAG 2.2 AA menggunakan keyboard dan screen reader. Keyboard selesai (FE39); pembaca layar sungguhan belum, langkahnya ada di `docs/accessibility-report.md`.
- [x] Verifikasi contrast seluruh token dan state.
- [x] Verifikasi focus order dan focus trap pada dialog/drawer.
- [x] Tambahkan live region untuk progress AI, toast, sync, dan error.
- [x] Tambahkan accessible name untuk seluruh chart dan action.
- [x] Sediakan data table alternatif untuk visualisasi. Grafik di Ringkasan memakai tabel di tab Kinerja.
- [x] Uji reduced motion.
- [x] Uji zoom 200% dan text resizing.
- [x] Uji viewport Android dan iOS utama.
- [~] Audit Lighthouse performance/accessibility/PWA. Aksesibilitas, praktik terbaik, dan SEO 100 di lima halaman. Performa ponsel 55–94, desktop 97; lihat `docs/web-performance.md`. Lighthouse tidak lagi punya audit PWA.
- [~] Tetapkan dan pantau dashboard p75 < 2,5 detik. Tercapai di simulasi 4G (2,4 detik); pemantauan di produksi belum ada.
- [x] Optimalkan client-component boundary dan bundle size.

### C16. Frontend Testing — P0

- [x] Tambahkan Vitest dan React Testing Library.
- [x] Tambahkan MSW untuk API mocks.
- [x] Unit test currency/date/percentage formatting.
- [x] Unit test allocation dan recommendation presentation states.
- [x] Component test form validation dan error states.
- [x] Component test navigation desktop/mobile.
- [x] Tambahkan Playwright E2E.
- [x] E2E onboarding → import → recommendation → decision.
- [x] E2E online → offline → draft → resync.
- [x] E2E stale data dan insufficient data.
- [x] E2E Android/iOS viewport.
- [x] Tambahkan accessibility regression tests: `apps/web/app/accessibility.test.tsx` (FE39).
- [ ] Tambahkan screenshot/visual regression baseline.

---

## D. Arsitektur Monorepo dan Backend yang Belum Dikerjakan

### D1. Struktur Target PRD

- [x] Scaffold root pnpm workspace dan Turborepo.
- [x] Pindahkan frontend menjadi `apps/web`; metadata repo lama disimpan sebagai bundle migrasi.
- [x] Buat `apps/api` untuk Express 5 + TypeScript.
- [x] Buat `packages/contracts` untuk Zod schema dan OpenAPI types.
- [x] Buat `packages/domain` untuk pure financial rules, scoring, dan optimizer.
- [x] Buat `packages/db` untuk Drizzle schema, migrations, dan repositories.
- [x] Buat `packages/ai` untuk prompt, schema, validator, dan evals.
- [x] Buat `packages/data-adapters` untuk provider interfaces.
- [~] Buat `packages/config` untuk shared TypeScript, ESLint, dan env validation. Shared env validation selesai; konsolidasi preset TypeScript/ESLint belum dilakukan.

### D2. API dan Data Platform

- [x] Scaffold Express API dengan versioned `/v1` routes.
- [x] Implementasikan secure cookies, CSRF, rate limit, validation, dan CORS policy. Rate limit per kelas dengan store Redis opsional (BE08).
- [x] Implementasikan problem+json errors dan stable error codes.
- [x] Implementasikan cursor pagination. Dipakai riwayat baseline (BE09) dan daftar transaksi (BE13).
- [x] Implementasikan Idempotency-Key middleware.
- [x] Provision PostgreSQL dan Drizzle migrations.
- [x] Implementasikan seluruh core entities dari PRD.
- [x] Simpan uang sebagai decimal/NUMERIC, bukan floating point.
- [x] Simpan timestamp UTC dan tampilkan Asia/Jakarta. E2E berjalan di zona waktu New York untuk membuktikannya.
- [x] Buat immutable facts dan point-in-time snapshots.
- [x] Buat audit trail.
- [ ] Provision Redis/QStash/Workflow. Driver QStash dan Redis sudah siap di kode; akunnya belum ada.
- [x] Implementasikan job retry, dedupe, reconciliation, dan DLQ.

### D3. Domain dan Analytics Engine

- [x] Implementasikan holdings/cost-basis engine.
- [x] Implementasikan return, CAGR, volatility, max drawdown, allocation, dan concentration.
- [x] Implementasikan asset-class-specific metrics. Metrik perusahaan untuk saham menunggu sumber laporan keuangan (lihat `docs/formulas.md`).
- [x] Implementasikan eligibility engine beserta reason codes.
- [x] Implementasikan stale data gate.
- [x] Implementasikan emergency-fund dan cash-buffer gate.
- [x] Implementasikan versioned scoring policy. Aturannya di `docs/scoring.md`.
- [x] Uji bobotnya dengan backtest walk-forward yang menolak data masa depan. Cara dan hasilnya di `docs/backtest.md`; harga tercatatnya belum cukup untuk mengusulkan bobot baru.
- [x] Implementasikan nominal optimizer dengan min subscription/lot, fee, exposure, dan cash buffer. Aturannya di `docs/allocation.md`.
- [x] Pastikan total allocation tidak melebihi investable cash.
- [x] Hasilkan HOLD/ACCUMULATE_CASH saat tidak ada solusi feasible.
- [x] Implementasikan scenario analysis. Aturannya di `docs/scenarios.md`, halamannya di `/portfolio/scenarios` (FE27).

### D4. Market Data

- [!] Putuskan provider data resmi/berlisensi untuk saham, obligasi, dan reksa dana.
- [!] Putuskan batas biaya market data bulanan.
- [x] Buat provider adapter interface. Input manual dan CSV memakainya; aturannya di `docs/prices.md`.
- [x] Implementasikan raw dan normalized market snapshots.
- [x] Validasi timestamp, completeness, outlier, dan corporate actions. Aturan aksi korporasi di `docs/corporate-actions.md`.
- [~] Integrasikan publikasi resmi BI/OJK/BPS. Dicatat manual atau lewat CSV; alasannya di `docs/data-sources.md`.
- [x] Implementasikan source, as-of, received-at, dan quality status.
- [x] Buat provider failure/degraded-mode runbook. `docs/runbooks/provider-failure.md`.

### D5. AI Orchestrator

- [x] Putuskan monthly OpenAI budget dan per-request token ceiling. Rp75.000 per bulan, 32.000 token masukan, dan 10.000 token keluaran.
- [x] Putuskan apakah behavior journal opt-in per analisis atau default dengan consent. Opt-in per entri dan per analisis, di atas persetujuan terpisah.
- [x] Integrasikan OpenAI Responses API hanya dari backend (belum dicoba dengan API key sungguhan).
- [x] Dukung Anthropic, Google Gemini, dan server kompatibel-OpenAI dengan pilihan model per pengguna (belum dicoba dengan API key sungguhan; `docs/ai-providers.md`).
- [x] Gunakan model/configuration dari environment, bukan browser.
- [x] Buat strict JSON Schema untuk recommendation output.
- [x] Kirim candidate IDs dan fact IDs, bukan universe instrumen terbuka.
- [x] Implementasikan grounded numeric validator.
- [x] Tolak instrument ID yang tidak dikenal.
- [x] Tolak angka tanpa fact reference.
- [x] Tolak allocation yang tidak feasible. Alokasinya harus sama persis dengan hitungan Iuno.
- [x] Simpan model, prompt, policy, formula, schema, dan snapshot versions. Model dan prompt kosong kalau Iuno menulis sendiri.
- [x] Buat insufficient-data fallback.
- [x] Buat API Assistant: pertanyaan, progres, riwayat, dan hapus, dengan jawaban yang diperiksa (`docs/assistant.md`).
- [~] Buat AI evaluation dataset dan release gates. Dataset, gerbang, dan mode langsung selesai untuk rekomendasi dan Assistant; belum ada model yang dinilai karena belum ada API key.

### D6. Security, Privacy, dan Compliance

- [x] Buat threat model, termasuk prompt injection dari sumber eksternal. `docs/threat-model.md`; setiap ancaman tinggi menyebut test-nya, dan sebuah test memastikan test itu ada.
- [~] Terapkan encryption in transit dan at rest. Koneksi ke database di komputer lain ditolak tanpa enkripsi, dan jurnal, percakapan, serta ekspor terenkripsi di database. Uji asap memeriksa HTTPS dan HSTS setelah setiap rilis (`docs/deployment.md`); enkripsi disk di Supabase diperiksa saat project-nya disiapkan.
- [x] Terapkan field-level encryption untuk catatan sangat sensitif. Jurnal (`docs/journal.md`) dan percakapan Assistant (`docs/assistant.md`).
- [~] Terapkan least-privilege DB roles. Role untuk API dan job sudah ada dan dipakai semua test; database yang sudah dipakai belum dialihkan, langkahnya di `docs/database-roles.md`.
- [x] Review RLS sebagai defense-in-depth. Setiap tabel punya policy untuk role API dan job, dan API hanya mencapai baris pengguna yang sedang masuk.
- [~] Terapkan redaction sebelum data dikirim ke AI. Data dari Iuno hanya berisi isian yang terdaftar, tanpa ID, email, dan catatan transaksi; teks yang kamu ketik sendiri di pertanyaan dikirim apa adanya.
- [x] Tetapkan retention schedule. Tabelnya di `docs/account-deletion.md`.
- [x] Buat export/delete workflows. `docs/export.md` dan `docs/account-deletion.md`.
- [x] Pastikan logs tidak merekam raw financial profile. Log, trace, metrik, dan laporan galat hanya berisi field yang terdaftar, dan test mencari data contoh di semua yang keluar (`docs/observability.md`).
- [x] Buat dependency and secret scanning.
- [x] Uji authZ, CSRF, injection, rate limit, dan secret leak. Semuanya berjalan di CI; `security.integration.test.ts` mengunjungi setiap endpoint dengan ID orang lain dan masukan berbahaya.
- [!] Lakukan kajian hukum Indonesia sebelum penggunaan publik/multi-user/monetisasi.
- [!] Verifikasi klasifikasi Penasihat Investasi, perlindungan konsumen, privasi, dan lisensi market data.

---

## E. Keputusan Produk yang Masih Terbuka

- [!] Apakah MVP hanya satu akun pribadi atau mendukung keluarga/multi-user?
- [!] Platform transaksi apa yang digunakan dan format CSV apa yang tersedia?
- [!] Cakupan obligasi: hanya SBN ritel atau termasuk tradable government/corporate bonds?
- [!] Apakah data EOD cukup atau diperlukan intraday?
- [!] Berapa target dana darurat dan aturan hard block sebelum investasi?
- [!] Berapa batas biaya OpenAI dan market data per bulan?
- [x] Apakah behavior journal diproses AI secara default atau opt-in per analisis? Opt-in per entri dan per analisis.
- [x] Pilih auth provider. Better Auth.
- [~] Pilih market data provider berlisensi. EODHD paket gratis untuk pemakaian pribadi; rilis ke orang lain butuh lisensi komersial (`docs/data-sources.md`).
- [x] Migrasi ke pnpm/Turborepo `apps/web` dilakukan pada fase foundation.

---

## F. Definition of Done MVP

- [x] Onboarding, risk profile, goal, transaction, dan portfolio summary dapat diselesaikan dengan data nyata (FE42).
- [x] Semua kandidat memiliki source, freshness, quality status, min order, dan point-in-time snapshot.
- [x] Pipeline hanya menghasilkan rekomendasi feasible atau explicit no-buy state. Aturannya di `docs/recommendations.md`.
- [~] Seluruh output AI schema-valid dan lulus numeric/evidence validation. Yang tidak lulus tidak pernah terbit; belum dibuktikan dengan model sungguhan (BE52).
- [x] Recommendation dapat direkonstruksi dari snapshot dan version metadata.
- [x] Decision accept/reject/defer tercatat dan dapat ditinjau.
- [x] Offline read, draft, sync, retry, dan conflict lulus pengujian.
- [~] Security, privacy, accessibility, performance, backup/restore, dan AI eval release gates lulus. Semua kecuali AI: belum ada model yang dinilai (BE52). Pembaca layar dan ponsel sungguhan menunggu FE44.
- [x] Tidak ada auto-trading. Test menjaga daftar layanan luar yang boleh dihubungi.
- [x] Disclaimer dan data limitation terlihat pada titik keputusan.
- [x] Runbook provider failure, stale data, OpenAI outage, retry, dan account deletion tersedia di `docs/runbooks/`.

---

## G. Urutan Kerja yang Disarankan untuk Sesi Berikutnya

1. Baca `TASK.md`, PRD, dan `apps/web/AGENTS.md`.
2. Jalankan `git status` dan jangan menimpa perubahan pengguna.
3. Jalankan `pnpm check` sebagai baseline.
4. Ambil satu task, sesuai urutannya.
5. Implementasikan sampai state loading, success, empty, error, offline, dan accessibility-nya sesuai risiko fitur.
6. Verifikasi dengan lint, type-check/build, test, dan QA visual responsif.
7. Perbarui checkbox dan catatan sesi di dokumen ini.

### Fokus berikutnya

Lihat task yang belum selesai di `TASK.md`, terutama Fase 7. Yang belum terbukti dari PRD ada di `docs/mvp-verification.md`.

---

## H. Log Sesi

### 3 Agustus 2026 — Frontend Foundation

- Membaca PRD v1.0.
- Menerapkan arahan visual moonlight dengan palet biru, putih, dan hitam.
- Membangun landing page, application shell, dashboard, onboarding, Assistant, recommendation detail, dan seluruh route IA.
- Menambahkan PWA manifest dan app icon dasar.
- Memisahkan mock data dan navigation config.
- Melakukan lint, production build, serta QA visual desktop/mobile.
- Status akhir: frontend foundation berhasil dibangun; integrasi data dan fitur produksi belum dimulai.

### 3 Agustus 2026 — Backend Foundation: Express API v1

- Target: membuat bagian backend terkecil berupa workspace Express 5 + TypeScript dan route API berversi.
- Yang selesai: membuat `apps/api`, entry point server, `GET /v1`, `GET /v1/health`, konfigurasi lint/type-check/build, serta dua integration smoke test dengan Supertest/Vitest.
- File utama yang berubah: `apps/api/**`, `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `pnpm-lock.yaml`, `README.md`, dan `.gitignore`.
- Verifikasi yang dijalankan: baseline `pnpm run lint` dan `pnpm run build`; lint, type-check, dan test khusus API; lalu `pnpm run check` untuk seluruh workspace (6 task lulus, 2 test API lulus).
- Masalah/risiko tersisa: health check baru memeriksa proses API; belum ada database readiness, middleware keamanan, kontrak Zod, `problem+json`, observability, atau endpoint domain.
- Checklist yang diperbarui: D1 `apps/api` dan D2 scaffold Express API `/v1` ditandai selesai.
- Rekomendasi langkah berikutnya: pada sesi backend berikutnya, kerjakan error foundation kecil berupa `problem+json`, stable error codes, handler 404/error, dan integration test-nya.

### 3 Agustus 2026 — Backend Contracts dan Error Foundation

- Target: membuat shared API contracts dan format error konsisten sebagai fondasi sebelum endpoint domain ditambahkan.
- Yang selesai: membuat `packages/contracts` dengan Zod schemas, inferred DTO types, generator OpenAPI 3.1, dan contract tests; menghubungkan response API ke shared types; menyediakan `GET /v1/openapi.json`; serta menambahkan centralized `problem+json` handler untuk route tidak ditemukan, malformed JSON, dan internal error dengan stable error codes.
- File utama yang berubah: `packages/contracts/**`, `apps/api/src/http/errors.ts`, route dan test API, `apps/api/package.json`, `turbo.json`, `pnpm-lock.yaml`, `README.md`, dan dokumen checklist ini.
- Verifikasi yang dijalankan: baseline `pnpm run check`, verifikasi terpisah contracts, dan final `pnpm run check` untuk seluruh workspace; 10 task lulus, 6 integration test API lulus, dan 3 contract test lulus.
- Masalah/risiko tersisa: OpenAPI baru mencakup endpoint foundation; belum ada validation middleware untuk request domain, structured logging, cursor pagination, idempotency persistence, atau middleware keamanan.
- Checklist yang diperbarui: D1 `packages/contracts` dan D2 `problem+json`/stable error codes ditandai selesai.
- Rekomendasi langkah berikutnya: kerjakan request foundation berupa Zod validation middleware, cursor pagination contract/helper, dan integration tests; lanjutkan idempotency hanya setelah desain penyimpanan replay/dedupe ditetapkan.

### 3 Agustus 2026 — Request, Pagination, dan Supabase Database Scaffold

- Target: menambahkan request validation, fondasi cursor pagination, serta template setup database untuk project Supabase yang sudah dibuat pemilik produk.
- Yang selesai: membuat Zod request-validation middleware dengan field-level problem details; menambahkan pagination query/page contracts, opaque versioned cursor codec, dan tests; membuat `packages/db` dengan Drizzle ORM/Postgres.js, env validation, runtime client factory, Drizzle Kit config, migration/schema/repository structure, root `.env.example`, dan panduan setup Supabase.
- File utama yang berubah: `apps/api/src/http/**`, shared contract schemas/tests, `packages/db/**`, `.env.example`, root scripts/README, `pnpm-lock.yaml`, dan checklist ini.
- Verifikasi yang dijalankan: targeted contracts/API/database checks, `drizzle-kit check` dengan URL dummy tanpa koneksi eksternal, dan final `pnpm run check`; 14 task lulus dengan 9 API tests, 5 contract tests, dan 2 database env tests.
- Masalah/risiko tersisa: tidak ada credential yang dipasang atau koneksi nyata yang dicoba; schema produk, SQL migration, repository domain, dan readiness check database belum dibuat; cursor belum dipakai endpoint list; secure cookies, CSRF, rate limit, dan CORS belum dikerjakan.
- Checklist yang diperbarui: D1 `packages/db` selesai; D2 validation/security bundle dan cursor pagination ditandai parsial sesuai lingkup aktual.
- Rekomendasi langkah berikutnya: setelah `.env` diisi pemilik produk, verifikasi koneksi read-only lalu tetapkan ownership/auth model sebelum membuat migration pertama untuk users/financial profiles; secara paralel, lanjutkan idempotency design atau security middleware sebagai kelompok terpisah.

### 3 Agustus 2026 — Verifikasi Koneksi Supabase

- Target: menghubungkan workspace dengan project Supabase yang telah diotorisasi melalui plugin dan memverifikasi kondisi database nyata.
- Yang selesai: menemukan project `rafaelevan-k's Project` (`your-project-ref`) di region Singapore; memverifikasi status `ACTIVE_HEALTHY`, PostgreSQL 17.6, query SQL remote, daftar tabel `public`, migration history, serta security/performance advisors; mengikat `.env.example` ke project ref, API URL, dan direct database host yang benar.
- File utama yang berubah: `.env.example`, `packages/db/README.md`, dan dokumen checklist ini.
- Verifikasi yang dijalankan: query `current_database/current_user/server_version`, list tabel dan migration melalui Supabase MCP, serta security dan performance advisors. Tidak ada tabel aplikasi, migration, atau advisory issue saat pemeriksaan.
- Masalah/risiko tersisa: connector tidak mengekspos password Postgres atau connection string runtime; pemilik produk tetap harus menyalin transaction pooler URL dan password dari dashboard ke `.env` lokal sebelum Express dapat membuka koneksi langsung.
- Checklist yang diperbarui: D2 provisioning PostgreSQL/Drizzle ditandai parsial—project dan koneksi agent sudah aktif, migration aplikasi belum ada.
- Rekomendasi langkah berikutnya: isi `.env` lokal tanpa membagikan secret, lalu jalankan readiness query dari Express; setelah keputusan auth/ownership dibuat, bangun dan terapkan migration pertama dengan RLS serta audit advisors ulang.

### 3 Agustus 2026 — API Config, Security, dan Safe Logging

- Target: menambahkan konfigurasi environment tervalidasi, guard HTTP dasar, dan observability request yang tidak merekam data finansial mentah.
- Yang selesai: membuat `packages/config` untuk API env parsing dan root `.env` loading; menambahkan Helmet, strict CORS allowlist, configurable rate limit, stable CORS/rate-limit problem codes, UUID request ID, serta Pino HTTP logging dengan serializer minimal yang membuang query string, headers, body, error message, dan stack.
- File utama yang berubah: `packages/config/**`, `apps/api/src/http/security.ts`, `apps/api/src/http/request-logging.ts`, API app/server/tests, shared problem codes, `.env.example`, `README.md`, `pnpm-lock.yaml`, dan checklist ini.
- Verifikasi yang dijalankan: targeted config/API lint, type-check, tests, dan build; final `pnpm run check` menjalankan 18 task sukses dengan 13 API tests, 5 contract tests, 3 config tests, dan 2 database tests.
- Masalah/risiko tersisa: rate limit masih memakai memory store per proses; production multi-instance membutuhkan Redis; secure cookies dan CSRF menunggu pilihan auth/session; preset TypeScript dan ESLint belum dikonsolidasikan ke `packages/config`; trace ID belum diteruskan ke database/job/AI karena komponen tersebut belum terintegrasi.
- Checklist yang diperbarui: D1 `packages/config` parsial, D2 security bundle tetap parsial dengan cakupan terbaru, dan D6 larangan raw financial profile pada logs ditandai selesai.
- Rekomendasi langkah berikutnya: putuskan auth provider/session model untuk secure cookies dan CSRF, atau kerjakan database readiness endpoint serta graceful connection lifecycle sebagai kelompok backend independen berikutnya.

### 3 Agustus 2026 — Pure Domain Portfolio dan Safety Gates

- Target: menyelesaikan lima task backend deterministik yang tidak bergantung pada keputusan auth, provider data, atau akses database produksi.
- Yang selesai: membuat `packages/domain`; mengimplementasikan FIFO holdings/cost-basis untuk unit utuh dan pecahan, realized P/L serta fee/tax; analytics time-weighted return yang menyesuaikan arus kas eksternal, CAGR, annualized volatility, max drawdown, allocation, dan concentration; stale-data gate dengan future-clock tolerance; serta hard gate dana darurat dan cash buffer.
- File utama yang berubah: `packages/domain/**`, `pnpm-lock.yaml`, root `README.md`, dan dokumen checklist ini.
- Verifikasi yang dijalankan: baseline `pnpm run check` sebelum perubahan; lint, type-check, 19 unit test, dan build khusus `@iuno/domain`; final full-workspace check dijalankan setelah pembaruan checklist.
- Masalah/risiko tersisa: engine belum dihubungkan ke endpoint/repository; corporate actions dan transaction types selain buy/sell tetap menjadi lingkup transaction ledger; periode annualisasi harus dipilih caller sesuai frekuensi data; target dana darurat tetap merupakan konfigurasi produk/pengguna.
- Checklist yang diperbarui: D1 `packages/domain`; D3 holdings/cost-basis; portfolio performance/allocation analytics; stale data gate; dan emergency-fund/cash-buffer gate ditandai selesai.
- Rekomendasi langkah berikutnya: bangun eligibility engine yang menggabungkan gate ini, lalu nominal optimizer dan property-based test bahwa total allocation tidak pernah melebihi investable cash.

### 3 Agustus 2026 — Supabase Core Schema, Immutable Facts, dan Audit Trail

- Target: menyelesaikan kelompok database berikutnya dan menerapkan migration tabel yang relasinya mengikuti model data inti PRD.
- Yang selesai: membuat schema Drizzle untuk seluruh 16 entitas inti serta empat tabel normalisasi (`holding_snapshot_positions`, `calculated_facts`, `recommendation_allocations`, dan `recommendation_fact_links`); menambahkan foreign key dan indeksnya, constraints domain, `NUMERIC` untuk uang/kuantitas, `timestamptz`, updated-at triggers, immutable snapshot/fact/recommendation guards, dan audit event berbasis SHA-256 hash tanpa menyimpan ulang raw financial payload.
- Deployment Supabase: migration `iuno_core_schema` berhasil diterapkan ke project `your-project-ref` sebagai version `20260803121933`; migration `register_drizzle_baseline` version `20260803122454` menyelaraskan history Drizzle agar migration awal tidak dijalankan ulang; seluruh 20 tabel memiliki RLS dan privileges `anon`/`authenticated` dicabut sampai ownership/auth model diputuskan.
- File utama yang berubah: `packages/db/src/schema/**`, `packages/db/migrations/0000_iuno_core_schema.sql`, metadata Drizzle migration, `packages/db/README.md`, dan dokumen checklist ini.
- Verifikasi yang dijalankan: lint/type-check dan 6 test package database; `drizzle-kit check`; query remote memastikan 20 tabel, 0 tabel tanpa RLS, 0 floating-point column, 46 `NUMERIC`, 0 timestamp tanpa timezone, 46 `timestamptz`, dan 0 foreign key tanpa indeks; smoke test transaksional membuktikan audit capture dan immutable guard lalu rollback seluruh data uji; final `pnpm run check` lulus 22/22 task workspace.
- Advisor Supabase: tidak ada warning/error. INFO `rls_enabled_no_policy` disengaja untuk model backend-only deny-by-default; INFO `unused_index` wajar karena seluruh tabel masih kosong.
- Checklist yang diperbarui: D2 provisioning/migration, core entities, exact decimal money, immutable facts/snapshots, dan audit trail selesai; timestamp/timezone serta D6 RLS ditandai parsial sesuai integrasi aktual.
- Masalah/risiko tersisa: Express belum membuka lifecycle koneksi database; belum ada repository domain; provider auth dan mapping ownership belum dipilih sehingga policy pengguna belum boleh dibuka; account deletion perlu workflow khusus yang menghormati immutable audit/snapshot retention.
- Rekomendasi langkah berikutnya: integrasikan database readiness dan graceful shutdown ke Express, lalu buat repository transaction/profile dengan Idempotency-Key middleware; setelah auth dipilih, tambahkan role/policy ownership dan uji authZ.

### 3 Agustus 2026 — CRUD Ringkasan dan Portofolio

- Target: menghubungkan halaman Ringkasan dan Portofolio ke CRUD backend serta memberi feedback success/error yang aman dan aksesibel.
- Yang selesai: menambahkan kontrak Zod dan OpenAPI untuk instrumen, portfolio summary, serta transaction list/create/replace/void; repository Drizzle single-owner; lifecycle koneksi Express; idempotency replay/conflict; validasi oversell, dependency lot saat void, dan konsistensi unit × harga; perhitungan holdings/P&L/allocation dari ledger; UI Portofolio nyata dengan empty/error state, dialog tambah/koreksi, konfirmasi void, inline error, dan toast `aria-live`; serta integrasi slice portofolio pada Ringkasan.
- Supabase: migration `audit_actor_fallback` diterapkan setelah smoke test menemukan actor audit `NULL`; smoke test create → update → void kemudian menghasilkan tiga audit event dengan actor fallback `system` dan seluruh data uji berhasil di-rollback.
- File utama yang berubah: `apps/api/src/portfolio/**`, `apps/api/src/routes/v1/**`, `packages/contracts/**`, `packages/db/src/repositories/**`, `packages/db/migrations/0001_audit_actor_fallback.sql`, `apps/web/features/portfolio/**`, `apps/web/features/dashboard/**`, `.env.example`, dan checklist ini.
- Verifikasi yang dijalankan: contract tests 6/6; API tests 18/18 termasuk idempotency, oversell, dan dependent-void; full workspace check 22/22; Drizzle migration check; web production build; read-only API runtime check ke Supabase menghasilkan summary dan ledger kosong yang valid; security/performance advisors tetap hanya INFO deny-by-default RLS tanpa policy dan unused index pada database baru.
- Masalah/risiko tersisa: auth provider belum dipilih sehingga MVP memakai satu owner dari environment server; market snapshot belum memiliki feed sehingga harga holdings memakai harga transaksi terakhir; CSV import, pagination/filtering, drift target, transaction detail read-only, dan offline sync belum dikerjakan; browser visual automation tidak tersedia pada sesi ini sehingga QA UI dilakukan melalui lint/build, bukan interaksi browser otomatis.
- Checklist yang diperbarui: C5 transaction ledger dan CRUD manual selesai; holdings detail, metrics UI, allocation drift, serta transaction detail ditandai parsial; status Dashboard dan koneksi runtime diperbarui.
- Rekomendasi langkah berikutnya: implementasikan auth/session ownership dan RLS policy per pengguna sebelum akses frontend langsung ke Supabase; setelah itu kerjakan CSV preview/import idempotent atau market snapshot ingestion.

### Template Log Sesi Baru

```md
### YYYY-MM-DD — Nama Fokus

- Target:
- Yang selesai:
- File utama yang berubah:
- Verifikasi yang dijalankan:
- Masalah/risiko tersisa:
- Checklist yang diperbarui:
- Rekomendasi langkah berikutnya:
```
