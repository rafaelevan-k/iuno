# Iuno Investment Assistant

> Product Requirements Document (PRD)  
> Versi 1.0 | 3 Agustus 2026 | Status: Final Draft  
> Personal, AI-assisted investment decision support  
> Reksa Dana • Obligasi • Saham

---

## Kontrol Dokumen

| **Atribut**     | **Nilai**                         |
|-----------------|-----------------------------------|
| Nama produk     | Iuno Investment Assistant         |
| Pemilik produk  | Rafael Evan Kristanto             |
| Versi           | 1.0                               |
| Target platform | PWA Android dan iOS; desktop web  |
| Frontend        | Next.js App Router + TypeScript   |
| Backend         | Express.js + TypeScript           |
| Status          | Siap menjadi dasar desain dan SRS |

## Ringkasan Keputusan Utama

- Produk diposisikan sebagai decision-support pribadi, bukan penasihat investasi berizin dan bukan mesin auto-trading.

- Mesin rekomendasi bersifat hybrid: perhitungan keuangan deterministik menghasilkan kandidat dan skor; GPT-5.6 Sol menjelaskan, menguji konsistensi, serta mempersonalisasi rekomendasi.

- Rekomendasi selalu mempertimbangkan nominal riil yang tersedia, minimum pembelian/lot, dana darurat, horizon, kebutuhan likuiditas, biaya, pajak, dan konsentrasi portofolio.

- MVP menggunakan input transaksi manual/CSV. Integrasi broker, APERD, atau KSEI hanya dilakukan melalui API resmi dan persetujuan eksplisit pada fase berikutnya.

- Mode offline mengizinkan baca data tersinkron, pencatatan transaksi/draft, jurnal, dan antrean perubahan; analisis AI serta penyegaran harga memerlukan koneksi.

## 1. Latar Belakang dan Visi Produk

Investor ritel sering menerima banyak angka—return, drawdown, yield, durasi, volatilitas, expense ratio, valuasi—tanpa kerangka yang konsisten untuk menghubungkannya dengan kemampuan membeli dan perilaku pribadi. Iuno Investment Assistant memusatkan data portofolio, arus kas investasi, profil risiko, tujuan, dan perilaku keputusan untuk menghasilkan analisis yang dapat ditelusuri.

Visi produk: menjadi co-pilot investasi pribadi yang disiplin, transparan, dan sadar nominal; membantu pengguna memahami “apa yang layak dipertimbangkan, berapa nominal yang aman, mengapa, dan risiko apa yang dapat menggagalkan tesisnya” tanpa mengambil alih keputusan pengguna.

## 2. Masalah yang Diselesaikan

| **ID** | **Masalah**                                                                                      | **Dampak**                                                       |
|--------|--------------------------------------------------------------------------------------------------|------------------------------------------------------------------|
| P-01   | Data reksa dana, obligasi, saham, dan portofolio tersebar.                                       | Perbandingan tidak konsisten dan memakan waktu.                  |
| P-02   | Rekomendasi umum mengabaikan budget bulanan dan minimum transaksi.                               | Rekomendasi tampak menarik tetapi tidak dapat dieksekusi.        |
| P-03   | Keputusan mudah dipengaruhi recency bias, FOMO, loss aversion, atau perubahan preferensi sesaat. | Perilaku menyimpang dari rencana jangka panjang.                 |
| P-04   | Keluaran LLM dapat terdengar meyakinkan walau data tidak lengkap.                                | Risiko keputusan berbasis asumsi atau halusinasi.                |
| P-05   | Tidak ada umpan balik terstruktur dari rekomendasi ke hasil aktual.                              | Sistem tidak belajar apakah sarannya sesuai perilaku dan tujuan. |

## 3. Tujuan, Sasaran, dan Non-Tujuan

### 3.1 Tujuan Produk

- Menyediakan satu sumber kebenaran untuk profil investor, cashflow investasi, portofolio, watchlist, transaksi, dan tesis investasi.

- Menghasilkan shortlist produk yang feasible secara nominal serta sesuai risiko dan horizon.

- Menyediakan penjelasan berbasis bukti dengan data freshness, asumsi, confidence, risiko utama, dan kondisi pembatal tesis.

- Mendeteksi pola perilaku keputusan dan memberi guardrail yang dapat dijelaskan.

- Memungkinkan penggunaan PWA yang cepat, aman, dan sebagian berfungsi offline pada Android maupun iOS.

### 3.2 Sasaran Terukur 6 Bulan

| **Metrik**               | **Target MVP**                                                            |
|--------------------------|---------------------------------------------------------------------------|
| Kelengkapan profil wajib | ≥ 95% sebelum rekomendasi nominal diaktifkan                              |
| Rekomendasi feasible     | 100% lolos minimum transaksi dan batas budget                             |
| Traceability             | 100% rekomendasi menyimpan snapshot data, versi formula, dan versi prompt |
| Data freshness           | Ditampilkan pada 100% kartu rekomendasi                                   |
| Latency dashboard        | p75 \< 2,5 detik pada koneksi 4G yang wajar                               |
| Analisis AI standar      | p75 \< 20 detik; status progres tersedia                                  |
| Crash-free sessions      | ≥ 99,5%                                                                   |
| Offline draft recovery   | ≥ 99% pada uji sinkronisasi                                               |

### 3.3 Non-Tujuan MVP

- Eksekusi beli/jual otomatis.

- Menjamin return atau memprediksi harga secara pasti.

- High-frequency trading atau sinyal sub-menit.

- Social trading, copy trading, atau rekomendasi publik.

- Pelaporan pajak resmi.

- Menggantikan penasihat investasi berizin atau nasihat profesional.

## 4. Pengguna, Konteks, dan Asumsi Awal

Primary persona adalah pemilik tunggal sistem: mahasiswa semester 6 dengan cashflow bulanan terbatas, mengutamakan pertumbuhan jangka panjang namun perlu menjaga likuiditas. Baseline konfigurasi awal—bukan aturan permanen—adalah kontribusi investasi sekitar Rp200.000 per bulan, kepemilikan awal RDPU dan RDO, serta evaluasi khusus terhadap drawdown produk obligasi. Semua parameter harus dapat diedit dan memiliki histori efektif.

| **Kebutuhan Persona**                              | **Implikasi Produk**                                       |
|----------------------------------------------------|------------------------------------------------------------|
| Budget kecil dan berubah                           | Nominal-aware optimizer; mendukung “tunda/kumpulkan dana”. |
| Horizon panjang, kebutuhan kas dekat tetap mungkin | Bucket tujuan dan cash-buffer gate.                        |
| Belajar sambil berinvestasi                        | Penjelasan istilah, skenario, dan alasan terstruktur.      |
| Sensitif terhadap drawdown produk tertentu         | Stress test, drawdown tolerance, dan review thesis.        |
| Penggunaan ponsel dominan                          | Mobile-first PWA dan offline journal.                      |

## 5. Prinsip Produk dan Guardrail Finansial

1.  Safety before ranking: sistem menilai kelayakan cashflow dan dana darurat sebelum memilih produk.

2.  No forced buy: hasil valid dapat berupa HOLD, WATCH, ACCUMULATE_CASH, REVIEW, atau CONSIDER_BUY.

3.  Evidence over eloquence: angka berasal dari data terstruktur; LLM tidak boleh menciptakan harga, return, yield, atau minimum pembelian.

4.  Explainable personalization: setiap penyesuaian berbasis perilaku harus menyebut sinyal yang digunakan dan dapat dinonaktifkan.

5.  Point-in-time reproducibility: rekomendasi lama dapat direkonstruksi dari snapshot dan versi model/formula.

6.  Human confirmation: tidak ada transaksi tanpa keputusan eksplisit pengguna di luar sistem.

Sebelum digunakan di luar keperluan pribadi atau dipublikasikan, lakukan kajian hukum Indonesia. OJK memiliki rezim perizinan untuk Penasihat Investasi; label “AI” atau disclaimer saja tidak otomatis menghapus kewajiban regulasi bila layanan diberikan kepada pihak lain.

## 6. Ruang Lingkup Fitur

| **Modul**         | **MVP**                                                                    | **Fase Lanjutan**                                            |
|-------------------|----------------------------------------------------------------------------|--------------------------------------------------------------|
| Akun & keamanan   | Single-user auth, passkey/OAuth, MFA opsional, session management          | Multi-user/household dengan isolasi tenant                   |
| Profil investor   | Tujuan, horizon, income, expense, budget, dana darurat, risk questionnaire | Adaptive risk review dan life-event detection                |
| Portofolio        | Manual entry, CSV import, holdings, transaction ledger, P/L                | Read-only integration resmi dengan broker/KSEI bila tersedia |
| Market data       | EOD price/NAB/yield, metadata, benchmark, freshness                        | Near-real-time licensed feed                                 |
| Analitik          | Return, CAGR, volatility, max drawdown, allocation, concentration          | Monte Carlo, factor exposure, tax-aware analytics            |
| Rekomendasi       | Hybrid scoring + GPT explanation + nominal allocation                      | Backtested policy learning dan scenario agent                |
| Behavior insights | Journal, decision/outcome feedback, bias flags                             | Personal behavioral model with explicit consent              |
| PWA               | Installable, cached shell, offline read/draft/sync                         | Richer push automation and background refresh                |

## 7. Alur Sistem End-to-End

7.  Onboarding: pengguna membuat akun, menyetujui privacy notice dan disclaimer, lalu menetapkan mata uang IDR.

8.  Financial baseline: pengguna mengisi pemasukan, pengeluaran, dana darurat, utang, nominal investasi rutin, tujuan, horizon, dan kebutuhan likuiditas.

9.  Risk profiling: kuesioner menilai capacity, willingness, knowledge, loss tolerance, dan time horizon secara terpisah; sistem menyimpan versi dan tanggal berlaku.

10. Portfolio setup: pengguna memasukkan transaksi manual/CSV. Sistem membentuk lot, cost basis, posisi, cash, dan alokasi.

11. Data ingestion: scheduler mengambil data pasar resmi/berlisensi, memvalidasi timestamp, kelengkapan, outlier, corporate action, serta menyimpan raw snapshot dan normalized facts.

12. Eligibility gate: rule engine menghapus kandidat yang melanggar minimum pembelian, budget, likuiditas, daftar larangan, data stale, atau batas risiko.

13. Quantitative scoring: analytics engine menghitung risk-adjusted score, biaya, kualitas, valuasi, diversifikasi, dan kesesuaian tujuan per kelas aset.

14. Nominal optimizer: engine membagi nominal tersedia dalam rupiah, menghormati lot/minimum subscription, target allocation, max position, dan cash buffer.

15. AI synthesis: Express mengirim hanya fakta terstruktur yang dibutuhkan ke GPT-5.6 Sol melalui Responses API; output wajib mengikuti JSON Schema.

16. Safety validation: backend memverifikasi setiap angka/citation key terhadap snapshot. Output yang tidak konsisten ditolak atau diturunkan menjadi “insufficient data”.

17. Presentation: pengguna melihat tindakan, nominal, alasan, risiko, confidence, freshness, alternatif, dan “what would change this recommendation”.

18. Decision & feedback: pengguna menerima/menolak/menunda, mencatat alasan dan emosi; hasil aktual dievaluasi tanpa menganggap return jangka pendek sebagai satu-satunya kebenaran.

## 8. Mesin Rekomendasi Hybrid

### 8.1 Pipeline dan Pembagian Tanggung Jawab

| **Lapisan**  | **Tanggung Jawab**                                                     | **Tidak Boleh Dilakukan**                               |
|--------------|------------------------------------------------------------------------|---------------------------------------------------------|
| Data layer   | Normalisasi harga, NAB, yield, fee, metadata, benchmark.               | Mengisi data hilang dengan tebakan LLM.                 |
| Rule engine  | Eligibility, budget, minimum order, stale-data block, exposure limits. | Meloloskan kandidat hanya karena skor tinggi.           |
| Quant engine | Metrik, ranking per asset class, scenario dan allocation constraints.  | Menyamakan formula lintas kelas aset tanpa penyesuaian. |
| GPT-5.6 Sol  | Sintesis, kritik, personalisasi penjelasan, pertanyaan lanjutan.       | Mengubah calculated facts atau mengeluarkan order.      |
| Validator    | Schema, numeric grounding, policy checks, audit log.                   | Mempublikasikan output invalid.                         |

### 8.2 Faktor Skor per Kelas Aset

| **Kelas**  | **Faktor Utama (contoh)**                                                                                           | **Catatan**                                                                    |
|------------|---------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------|
| Reksa Dana | CAGR multi-periode, max drawdown, volatility, consistency, AUM, expense, benchmark alpha, redemption terms.         | Bandingkan hanya kategori dan horizon yang sepadan.                            |
| Obligasi   | Yield-to-maturity, duration, maturity, coupon, credit quality, liquidity, call risk, rate scenario.                 | Pisahkan SBN ritel, obligasi pemerintah tradable, dan korporasi.               |
| Saham      | Quality, growth, valuation, profitability, leverage, liquidity, volatility, drawdown, diversification contribution. | Harga murah tidak otomatis undervalued; corporate action wajib diperhitungkan. |

Contoh skor kandidat: FitScore = 25% GoalFit + 20% RiskFit + 15% LiquidityFit + 15% DiversificationBenefit + 15% Quality + 10% CostEfficiency. Bobot bukan hard-coded: disimpan sebagai recommendation_policy_version dan dikalibrasi melalui backtest serta review manual. Return masa lalu tidak boleh menjadi faktor tunggal.

### 8.3 Nominal-Aware Allocation

- InvestableCash = min(budget periode, free cash yang dikonfirmasi) − committed purchases − required cash buffer.

- Hard constraints: minimum subscription/lot, harga terkini + buffer slippage/fee, max asset/issuer exposure, forbidden list, horizon, dan emergency-fund gate.

- Soft constraints: jarak terhadap target allocation, diversification gain, preference, dan biaya switching.

- Jika tidak ada solusi feasible, action = ACCUMULATE_CASH atau HOLD; sistem menunjukkan nominal minimum dan estimasi periode untuk mencapainya.

- Untuk saham BEI, optimizer membulatkan ke lot yang berlaku pada data instrumen dan tidak memakai fractional share kecuali platform resmi mendukung.

### 8.4 Behavioral Personalization

| **Sinyal**    | **Deteksi**                                                     | **Intervensi**                                             |
|---------------|-----------------------------------------------------------------|------------------------------------------------------------|
| FOMO          | Pembelian setelah kenaikan tajam + journal urgency tinggi       | Cooling-off prompt dan base-rate comparison                |
| Loss aversion | Sering menjual rugi cepat tetapi menahan keputusan tanpa thesis | Review thesis, horizon, dan pre-commitment rule            |
| Recency bias  | Bobot keputusan berlebihan pada 1–3 bulan terakhir              | Tampilkan multi-period view dan stress window              |
| Risk drift    | Pilihan aktual lebih agresif dari profil/capacity               | Minta re-assessment sebelum rekomendasi agresif            |
| Budget drift  | Kontribusi melebihi batas atau mengganggu kebutuhan kas         | Block nominal recommendation dan minta konfirmasi baseline |

Behavior score tidak boleh menjadi diagnosis psikologis. Pengguna dapat melihat, memperbaiki, mengekspor, atau menghapus seluruh sinyal. Sinyal sensitif tidak dikirim ke model kecuali diperlukan dan disetujui dalam pengaturan privasi.

## 9. Persyaratan Fungsional

| **ID** | **Nama**                  | **Acceptance Ringkas**                                                                                         | **Prioritas** |
|--------|---------------------------|----------------------------------------------------------------------------------------------------------------|---------------|
| FR-001 | Profil finansial berversi | Sistem menyimpan baseline keuangan dengan effective_from dan histori perubahan.                                | Must          |
| FR-002 | Risk assessment           | Menghitung capacity dan willingness terpisah; nilai terendah menjadi batas risiko default.                     | Must          |
| FR-003 | Goal buckets              | Setiap tujuan memiliki target nominal, tanggal, prioritas, dan kebutuhan likuiditas.                           | Must          |
| FR-004 | Transaction ledger        | CRUD transaksi buy/sell/subscription/redemption/dividend/coupon/fee/tax/cash.                                  | Must          |
| FR-005 | CSV import                | Preview, mapping kolom, validation, deduplication, dan rollback import.                                        | Must          |
| FR-006 | Holdings engine           | Menghitung quantity, average cost, realized/unrealized P&L dan allocation.                                     | Must          |
| FR-007 | Instrument catalog        | Menyimpan kelas, issuer/manager, currency, minimum buy, fees, status, dan sumber.                              | Must          |
| FR-008 | Market snapshot           | Menyimpan raw dan normalized snapshot, source, as_of, received_at, dan quality status.                         | Must          |
| FR-009 | Watchlist                 | Tambah produk, target/alert, catatan, dan alasan pemantauan.                                                   | Must          |
| FR-010 | Recommendation request    | Pengguna memilih tujuan, nominal, horizon, kelas aset, dan batasan tambahan.                                   | Must          |
| FR-011 | Eligibility engine        | Menolak kandidat invalid dan menyimpan reason codes.                                                           | Must          |
| FR-012 | Quant scoring             | Menghasilkan component scores, raw metrics, policy version, dan rank.                                          | Must          |
| FR-013 | Nominal optimizer         | Menghasilkan alokasi feasible atau alasan tidak ada solusi.                                                    | Must          |
| FR-014 | AI explanation            | Menghasilkan schema-valid action, summary, reasons, risks, alternatives, questions, dan invalidation triggers. | Must          |
| FR-015 | Numeric grounding         | Memverifikasi angka keluaran AI pada fact IDs; mismatch memblokir publikasi.                                   | Must          |
| FR-016 | Recommendation detail     | Menampilkan freshness, confidence, assumptions, fees, source references, dan disclaimer.                       | Must          |
| FR-017 | Decision log              | Mencatat accept/reject/defer, nominal aktual, alasan, dan optional emotion tag.                                | Must          |
| FR-018 | Outcome review            | Menilai kesesuaian proses, bukan hanya return; jadwal review per thesis.                                       | Should        |
| FR-019 | Behavior insights         | Mendeteksi pola dengan confidence dan menyediakan correction/delete control.                                   | Should        |
| FR-020 | Scenario analysis         | Rate up/down, market drawdown, income shock, dan contribution change.                                          | Should        |
| FR-021 | Offline read              | Membuka dashboard snapshot, holdings, recommendations, dan education cache terakhir.                           | Must          |
| FR-022 | Offline writes            | Menyimpan draft transaksi/journal dengan idempotency key dan sync queue.                                       | Must          |
| FR-023 | Conflict resolution       | Field-level merge jika aman; transaksi konflik meminta pilihan pengguna.                                       | Must          |
| FR-024 | Push notifications        | Opt-in alert untuk data/review; payload tidak memuat data finansial sensitif.                                  | Should        |
| FR-025 | Export/delete             | Ekspor JSON/CSV dan hapus akun beserta data pribadi.                                                           | Must          |
| FR-026 | Audit trail               | Catat siapa/apa/kapan untuk perubahan profil, data, policy, prompt, dan rekomendasi.                           | Must          |
| FR-027 | Admin health              | Single-user diagnostic untuk feed health, stale data, failed jobs, dan AI cost.                                | Should        |

## 10. User Stories dan Acceptance Criteria Kritis

### US-01 — Sebagai pengguna, saya ingin rekomendasi sesuai Rp200.000 yang benar-benar dapat dibeli.

- Semua kandidat mencantumkan minimum buy/lot dan timestamp harga.

- Total rencana tidak melebihi investable cash termasuk fee/buffer.

- Jika tidak feasible, sistem memberi ACCUMULATE_CASH dan gap nominal.

### US-02 — Sebagai pengguna, saya ingin tahu mengapa RDO saya masih layak dipertahankan atau perlu ditinjau.

- Perbandingan memakai kategori, benchmark, horizon dan biaya sepadan.

- Keluaran memisahkan fakta, inferensi, dan data yang belum tersedia.

- Keputusan memuat thesis invalidation dan review date, bukan jaminan.

### US-03 — Sebagai pengguna PWA, saya ingin mencatat transaksi saat offline.

- Draft tersimpan lokal terenkripsi sejauh kemampuan platform.

- UI menandai status pending sync.

- Retry menggunakan idempotency key; tidak membuat transaksi ganda.

### US-04 — Sebagai pengguna, saya ingin mengoreksi asumsi AI tentang perilaku saya.

- Setiap insight menampilkan sinyal dan confidence.

- Pengguna dapat menandai salah, mengubah, atau menghapus.

- Koreksi mempengaruhi analisis berikutnya dan tercatat di audit.

## 11. Information Architecture dan Layar

| **Route/Layar**      | **Isi Utama**                                                                            |
|----------------------|------------------------------------------------------------------------------------------|
| /onboarding          | Consent, baseline, risk assessment, goals, portfolio import                              |
| /dashboard           | Net worth investasi, allocation, contribution status, risk alerts, latest recommendation |
| /portfolio           | Holdings, transactions, performance, income, fees, allocation drift                      |
| /explore             | Filter dan compare reksa dana/obligasi/saham; freshness dan source                       |
| /assistant           | Form analysis, streaming/progress, structured recommendation, follow-up                  |
| /recommendations/:id | Snapshot lengkap, score breakdown, nominal plan, risks, alternatives, audit metadata     |
| /behavior            | Journal, patterns, corrections, decision quality review                                  |
| /goals               | Goal buckets, progress, horizon, priority, required contribution                         |
| /settings            | Profile, privacy, data sources, model budget, notifications, export/delete               |
| /system-health       | Feed freshness, sync queue, failed jobs, AI usage/cost                                   |

## 12. Tech Stack yang Direkomendasikan

| **Lapisan**   | **Pilihan**                                                            | **Alasan**                                                                     |
|---------------|------------------------------------------------------------------------|--------------------------------------------------------------------------------|
| Monorepo      | pnpm + Turborepo                                                       | Berbagi types, schema, config, dan domain logic antara Next dan Express.       |
| Frontend      | Next.js 16 App Router, React, TypeScript                               | SSR/RSC untuk shell cepat, routing modern, metadata PWA, dan ekosistem matang. |
| UI            | Tailwind CSS + shadcn/ui + Recharts                                    | Mobile-first, accessible primitives, visualisasi portofolio.                   |
| State/data    | TanStack Query + Zustand (UI only)                                     | Server-state cache/sync terpisah dari state lokal ringan.                      |
| PWA           | Web App Manifest + custom service worker/Serwist + IndexedDB (Dexie)   | Installable, precache app shell, runtime cache, offline mutation queue.        |
| Backend       | Express.js 5 + TypeScript + Zod                                        | REST API eksplisit, middleware, validation, dan shared contracts.              |
| API docs      | OpenAPI 3.1 generated from schema                                      | Kontrak dapat diuji dan dipakai menghasilkan client.                           |
| Database      | PostgreSQL 18 managed (Neon/Vercel Marketplace)                        | Relasional, transaksi kuat, JSONB, RLS, point-in-time data.                    |
| ORM           | Drizzle ORM + SQL migrations                                           | Type-safe dan tetap dekat dengan SQL untuk analytics.                          |
| Jobs/cache    | Upstash QStash/Workflow + Redis                                        | Scheduler, retry, dedupe, rate limit, caching; cocok dengan serverless Vercel. |
| AI            | OpenAI Responses API; gpt-5.6-sol; Structured Outputs                  | Reasoning kompleks dengan keluaran JSON yang dapat divalidasi.                 |
| Auth          | Better Auth/Auth.js atau Clerk; passkey + OAuth                        | Session aman; pilih managed auth bila ingin mengurangi beban operasional.      |
| Observability | Sentry + OpenTelemetry + structured logs                               | Trace request → data snapshot → AI call → recommendation.                      |
| Testing       | Vitest, Supertest, Playwright, MSW                                     | Unit, API integration, E2E PWA/offline, dan mock feed.                         |
| Deployment    | Vercel: web dan Express sebagai dua project; DB/Redis region Singapore | Deploy sederhana; fungsi dekat database mengurangi latency.                    |

Catatan versi: gunakan versi latest stable pada saat implementasi dan pin lockfile. Next.js 16.2.12 merupakan versi dokumentasi saat PRD ini dibuat. Express dapat dideploy langsung sebagai Vercel Function. Pekerjaan panjang/terjadwal tidak dijalankan dalam request pengguna; gunakan queue/workflow.

## 13. Arsitektur Logis

| **Komponen**     | **Berkomunikasi Dengan**                        | **Fungsi**                                               |
|------------------|-------------------------------------------------|----------------------------------------------------------|
| Next.js PWA      | Express REST/SSE, IndexedDB, Push Service       | UI, cache, offline queue, installability                 |
| Express API      | PostgreSQL, Redis/QStash, OpenAI, data adapters | AuthZ, orchestration, validation, domain services        |
| Market adapters  | IDX/BI/OJK/provider berlisensi                  | Ingestion per sumber; raw + normalized snapshots         |
| Analytics engine | PostgreSQL snapshots                            | Metrik, eligibility, score, scenario, optimizer          |
| AI orchestrator  | Analytics facts, OpenAI Responses API           | Prompt assembly, structured output, grounding validation |
| Worker endpoints | QStash/Workflow, adapters, AI orchestrator      | Refresh, recompute, retry, notifications                 |

### 13.1 Struktur Monorepo

| **Path**               | **Isi**                                           |
|------------------------|---------------------------------------------------|
| apps/web               | Next.js PWA                                       |
| apps/api               | Express API                                       |
| packages/contracts     | Zod schemas + OpenAPI types                       |
| packages/domain        | Pure domain rules, scoring, nominal optimizer     |
| packages/db            | Drizzle schema, migrations, repositories          |
| packages/ai            | Prompt templates, JSON schemas, validators, evals |
| packages/data-adapters | Provider interfaces dan mapping                   |
| packages/config        | ESLint, TypeScript, environment validation        |

## 14. Model Data Inti

| **Entitas**               | **Field Kunci / Tujuan**                                                   |
|---------------------------|----------------------------------------------------------------------------|
| users                     | identity, locale, currency, timezone                                       |
| financial_profiles        | income, expenses, debt, emergency fund, investable budget, effective dates |
| risk_assessments          | capacity, willingness, knowledge, horizon, answers, version                |
| goals                     | target, date, priority, liquidity need, target allocation                  |
| instruments               | asset class, symbol, issuer/manager, min order, fees, status               |
| market_snapshots          | instrument, values JSONB, source, as_of, received_at, quality              |
| transactions              | type, quantity, price/NAB, fee, tax, date, idempotency key                 |
| holdings_snapshots        | quantity, cost, value, P/L, allocation, as_of                              |
| recommendation_requests   | goal, budget, constraints, requested_at                                    |
| recommendation_candidates | eligibility, metrics, scores, reason codes                                 |
| recommendations           | action, allocations, explanation, confidence, model/prompt/policy versions |
| decision_logs             | accepted/rejected/deferred, amount, reason, emotion tags                   |
| behavior_signals          | type, evidence refs, confidence, status/correction                         |
| journal_entries           | thesis, emotion, expectation, review date                                  |
| sync_operations           | client op ID, entity, payload, status, conflict                            |
| audit_events              | actor, action, entity, before/after hash, trace ID                         |

Seluruh fakta yang digunakan rekomendasi harus dapat dirujuk melalui immutable fact_id. Data raw tidak ditimpa; koreksi membuat versi baru. Uang disimpan sebagai NUMERIC/decimal dalam unit mata uang, bukan floating point. Timestamp disimpan UTC dan ditampilkan Asia/Jakarta.

## 15. API Utama

| **Method & Endpoint**                  | **Tujuan**                                 |
|----------------------------------------|--------------------------------------------|
| POST /v1/profile/financial-baselines   | Membuat versi baseline baru                |
| POST /v1/risk-assessments              | Submit dan hitung profil risiko            |
| GET /v1/instruments                    | Filter katalog                             |
| POST /v1/imports/transactions/preview  | Validasi CSV tanpa commit                  |
| POST /v1/imports/transactions/commit   | Commit import idempotent                   |
| GET /v1/portfolio/summary              | Ringkasan portofolio point-in-time         |
| POST /v1/recommendation-requests       | Memulai pipeline; mengembalikan job ID     |
| GET /v1/recommendation-jobs/:id/events | Progress via SSE/polling fallback          |
| GET /v1/recommendations/:id            | Detail hasil tervalidasi                   |
| POST /v1/recommendations/:id/decision  | Catat keputusan pengguna                   |
| POST /v1/sync/batch                    | Sinkronisasi operasi offline idempotent    |
| GET /v1/data-health                    | Freshness dan quality sumber               |
| POST /v1/privacy/export                | Buat ekspor data                           |
| DELETE /v1/account                     | Hapus akun dengan re-auth dan grace period |

Semua endpoint mutasi menerima Idempotency-Key. Error menggunakan problem+json dengan code stabil. Pagination berbasis cursor. API AI tidak pernah menerima OpenAI API key dari browser; key hanya berada pada backend secret store.

## 16. Kontrak Keluaran AI

| **Field**             | **Aturan**                                                                  |
|-----------------------|-----------------------------------------------------------------------------|
| action                | Enum: CONSIDER_BUY, HOLD, WATCH, ACCUMULATE_CASH, REVIEW, INSUFFICIENT_DATA |
| allocations           | instrument_id, amount_idr, units/lots, calculated_fact_ids                  |
| summary               | Bahasa Indonesia, ringkas, tidak menjanjikan hasil                          |
| reasons / risks       | Setiap item wajib memiliki evidence_fact_ids                                |
| confidence            | low/medium/high + alasan kelengkapan/freshness, bukan probabilitas return   |
| assumptions           | Asumsi eksplisit yang dapat dikonfirmasi pengguna                           |
| alternatives          | Maksimal 3, tetap lolos eligibility                                         |
| invalidation_triggers | Kondisi yang memicu review, bukan auto-sell                                 |
| data_as_of            | Timestamp snapshot termuda/tertua dan sumber                                |
| disclaimer            | Decision-support; keputusan dan verifikasi akhir oleh pengguna              |

Gunakan Structured Outputs dengan strict JSON Schema. GPT menerima candidate IDs dan fact IDs, bukan kebebasan memilih produk di luar shortlist. Validator menolak instrument_id yang tidak dikenal, angka tanpa fact reference, amount yang tidak feasible, serta klaim numerik yang berbeda dari snapshot.

## 17. Persyaratan PWA dan Offline

| **Area**       | **Requirement**                                                                                                  |
|----------------|------------------------------------------------------------------------------------------------------------------|
| Installability | Manifest valid, 192/512 icons, maskable icon, standalone display, HTTPS, theme/background color.                 |
| iOS            | Panduan Add to Home Screen; fitur push hanya setelah instalasi dan user gesture; graceful fallback.              |
| Caching        | Precache shell; stale-while-revalidate untuk katalog non-sensitif; network-first untuk portfolio/recommendation. |
| Offline data   | IndexedDB menyimpan snapshot minimal, draft, sync queue; tidak menyimpan API key/token jangka panjang.           |
| Sync           | Idempotent batch, retry backoff, tombstone, server version/ETag, conflict UI.                                    |
| Update         | Service worker update prompt; schema migration IndexedDB diuji.                                                  |
| Privacy        | Notifikasi tidak memuat saldo, nominal, nama produk sensitif, atau rekomendasi detail di lock screen.            |

## 18. Non-Functional Requirements

| **Kategori**  | **Requirement**                                                                                                                   |
|---------------|-----------------------------------------------------------------------------------------------------------------------------------|
| Security      | OWASP ASVS-inspired controls; CSRF protection, secure cookies, CSP, rate limit, validation, secret rotation, dependency scanning. |
| Privacy       | Data minimization, purpose limitation, explicit consent, export/delete, retention schedule, redaction before LLM.                 |
| Availability  | Target MVP 99,5%; degraded mode menampilkan snapshot lama dengan label stale.                                                     |
| Performance   | API non-AI p95 \< 800 ms (region-aligned); dashboard p75 \< 2,5 s; AI async/progress.                                             |
| Reliability   | At-least-once jobs + idempotent handlers; DLQ; reconciliation; provider circuit breaker.                                          |
| Accessibility | WCAG 2.2 AA; keyboard, screen reader labels, contrast, reduced motion, chart table alternative.                                   |
| Observability | Trace ID end-to-end; logs tanpa raw financial profile; metrics latency/error/cost/freshness.                                      |
| Auditability  | Immutable snapshots and versioned policy/prompt/model; retention configurable.                                                    |
| Portability   | Provider adapter interface; export JSON/CSV; no critical calculation locked inside LLM.                                           |

## 19. Keamanan, Privasi, dan Compliance

- Pisahkan PII, financial facts, dan analytics where practical; enkripsi in transit dan at rest; field-level encryption untuk catatan sangat sensitif.

- Gunakan least privilege database roles. RLS dapat menjadi defense-in-depth, tetapi service role pemilik tabel tidak boleh diasumsikan tunduk pada RLS.

- Kirim ke OpenAI hanya data yang diperlukan, gunakan user pseudonymous ID, hindari nama/identitas, dan evaluasi store=false/retention sesuai kebutuhan organisasi.

- Simpan prompt/output hanya jika dibutuhkan audit; redaksi data sensitif dan tetapkan retention period.

- Lakukan threat model untuk prompt injection dari berita/dokumen eksternal. Semua konten eksternal diperlakukan sebagai data, bukan instruksi.

- Jangan scrape akun broker dengan kredensial pengguna. Integrasi dilakukan via OAuth/API resmi/read-only bila tersedia.

- Sebelum menjadi produk publik, konsultasikan klasifikasi Penasihat Investasi, perlindungan konsumen, privasi, dan lisensi distribusi market data dengan profesional hukum Indonesia.

## 20. Data Strategy dan Sumber

| **Kebutuhan**        | **Urutan Sumber**                                          | **Kebijakan**                                                |
|----------------------|------------------------------------------------------------|--------------------------------------------------------------|
| Saham/obligasi bursa | IDX Market Data berlisensi → provider resmi/berlisensi     | Patuhi hak redistribusi; simpan source/as_of.                |
| Makro & suku bunga   | Bank Indonesia/OJK/BPS official publications               | Adapter dengan validation dan archive snapshot.              |
| Reksa dana           | APERD/manajer investasi/bank kustodian/provider berlisensi | Verifikasi NAB, kategori, fee, min subscription, redemption. |
| Portofolio pribadi   | Manual/CSV → integrasi resmi read-only                     | Tidak menyimpan password broker; reconciliation.             |
| Berita/filing        | IDX/issuer/official filing first                           | Pisahkan fakta primer dari artikel sekunder.                 |

MVP tidak mengasumsikan adanya API gratis yang mencakup semua produk Indonesia. IDX secara resmi menawarkan layanan data saham, obligasi, dan derivatif melalui langganan. Karena sistem pribadi tidak membutuhkan sinyal sub-menit, EOD/delayed data yang legal dan terdokumentasi lebih tepat daripada feed tidak resmi.

## 21. Strategi Penggunaan dan Biaya GPT-5.6 Sol

- Gunakan model ID gpt-5.6-sol (atau alias gpt-5.6 bila sengaja ingin mengikuti default keluarga) melalui Responses API.

- Reasoning effort medium sebagai default; naikkan hanya untuk comparative deep analysis atau portfolio scenario yang kompleks.

- Batasi konteks dengan computed facts dan retrieval terarah; jangan kirim seluruh histori transaksi setiap kali.

- Gunakan prompt caching untuk policy/instructions yang stabil dan semantic cache hanya untuk data non-personal yang identik.

- Tetapkan monthly AI budget, per-request token ceiling, timeout, dan user-visible cost estimate.

- Harga publik saat PRD dibuat: short-context input \$5/1M token dan output \$30/1M token. Contoh 20k input + 2k output sekitar \$0,16 sebelum caching/tool charges; harga harus dibaca dari konfigurasi, bukan hard-coded UI.

## 22. Testing dan AI Evaluation

| **Lapisan**     | **Pengujian**                                                                                                |
|-----------------|--------------------------------------------------------------------------------------------------------------|
| Domain unit     | Return, drawdown, YTM/duration helpers, allocation, rounding lot, fee, stale gate.                           |
| Property-based  | Total allocation tidak melebihi cash; quantity non-negative; idempotency.                                    |
| Integration     | DB transaction, market adapters, QStash signature, OpenAI mocked contract.                                   |
| E2E             | Onboarding → import → recommendation → decision; online/offline/resync; Android/iOS viewport.                |
| Security        | AuthZ, CSRF, injection, prompt injection, rate limit, secret leak, dependency audit.                         |
| AI eval dataset | Normal market, missing data, stale data, tiny budget, conflicting goals, drawdown, FOMO text.                |
| AI metrics      | Schema pass, numeric grounding, evidence coverage, feasible allocation, unsupported claim rate, tone safety. |
| Backtest        | Walk-forward, point-in-time dataset, no survivorship/look-ahead bias; compare rule baseline.                 |

Release gate AI: 100% schema-valid after validator, 100% allocation feasibility, 100% numeric claims grounded, dan 0 transaksi otomatis. Kualitas rekomendasi tidak dinilai hanya dari return jangka pendek; gunakan suitability, process adherence, risk-adjusted outcome, serta calibration.

## 23. Analytics Produk

- Funnel: onboarding complete → portfolio complete → recommendation requested → opened → decision logged → reviewed.

- Recommendation quality: eligibility rejection rate, feasible result rate, evidence coverage, user correction rate, stale-data rate.

- Behavior: percentage decisions following stated plan, cooling-off completion, budget drift events; tidak memakai dark patterns.

- System: sync conflicts, duplicate prevention, job retries, provider failure, token usage, AI spend.

- Privacy: consent state, export/delete completion, retention deletion jobs; tanpa merekam raw sensitive input pada analytics pihak ketiga.

## 24. Roadmap Implementasi

| **Fase**                         | **Durasi Estimasi** | **Deliverable**                                                        |
|----------------------------------|---------------------|------------------------------------------------------------------------|
| 0 — Discovery & legal/data spike | 1–2 minggu          | Provider feasibility, licensing, formula spec, threat model, wireframe |
| 1 — Foundation                   | 2 minggu            | Monorepo, auth, DB, audit, CI/CD, design system, PWA shell             |
| 2 — Portfolio core               | 3 minggu            | Profile, goals, risk, transaction ledger, CSV, holdings analytics      |
| 3 — Market & quant               | 3–4 minggu          | Adapters, snapshots, metrics, eligibility, scoring, optimizer          |
| 4 — AI assistant                 | 2–3 minggu          | Responses API, schema, grounding validator, evals, cost controls       |
| 5 — Offline & hardening          | 2–3 minggu          | IndexedDB sync, push, conflict UI, security/performance/a11y tests     |
| 6 — Private beta                 | 2 minggu            | Real-data validation, calibration, backup/restore, operating runbook   |

Total realistis untuk satu pengembang: sekitar 15–19 minggu untuk MVP yang aman dan dapat diaudit. Versi demonstrasi dapat lebih cepat, tetapi data ingestion, formula validation, offline sync, dan AI eval tidak sebaiknya dipotong jika sistem dipakai untuk keputusan uang nyata.

## 25. Risiko Proyek dan Mitigasi

| **Risiko**                           | **Dampak**                  | **Mitigasi**                                                                       |
|--------------------------------------|-----------------------------|------------------------------------------------------------------------------------|
| Data berlisensi mahal/tidak tersedia | Cakupan produk berkurang    | Mulai EOD, manual/CSV, adapter provider; jangan scraping ilegal.                   |
| LLM hallucination/overconfidence     | Keputusan salah             | Shortlist tertutup, structured output, numeric grounding, insufficient-data state. |
| Overfitting perilaku/history pendek  | Personalisasi menyesatkan   | Minimum evidence, confidence, correction, rule baseline.                           |
| Market regime change                 | Skor historis tidak relevan | Multi-window, stress scenario, policy version, periodic review.                    |
| Serverless timeout/retry duplicate   | Job/output ganda            | Async workflow, idempotency, dedupe, reconciliation.                               |
| Offline conflict                     | Ledger salah                | Immutable transaction ops, versioning, explicit conflict resolution.               |
| Scope menjadi publik                 | Regulatory exposure         | Private access; legal review sebelum multi-user/monetization.                      |
| API cost spike                       | Biaya tak terkendali        | Budget caps, token limits, caching, usage dashboard, kill switch.                  |

## 26. Definition of Done MVP

- Pengguna dapat menyelesaikan onboarding, risk profile, goal, transaksi, dan portfolio summary.

- Data kandidat memiliki source, freshness, quality status, min order, dan point-in-time snapshot.

- Pipeline menghasilkan hanya rekomendasi feasible atau explicit no-buy state.

- Semua keluaran GPT mengikuti schema dan lulus numeric/evidence validation.

- Offline read/draft/sync lulus skenario kehilangan koneksi, retry, dan conflict.

- Security, privacy, accessibility, performance, backup/restore, dan AI eval release gates lulus.

- Tidak ada auto-trading; disclaimer dan data limitations terlihat pada titik keputusan.

- Runbook provider failure, stale data, OpenAI outage, job retry, dan account deletion tersedia.

## 27. Pertanyaan Terbuka Sebelum Development

19. Apakah MVP hanya untuk satu akun milik Anda, atau perlu dukungan keluarga/multi-user sejak awal?

20. Platform transaksi apa yang dipakai untuk RDPU/RDO/saham, dan format ekspor apa yang tersedia?

21. Apakah cakupan obligasi MVP hanya SBN ritel, atau termasuk obligasi pemerintah tradable dan korporasi?

22. Apakah rekomendasi cukup EOD, atau ada kebutuhan intraday yang memiliki konsekuensi biaya data?

23. Berapa target dana darurat dan aturan hard block sebelum investasi?

24. Berapa batas biaya API OpenAI dan market data per bulan?

25. Apakah riwayat journal perilaku boleh diproses AI secara default atau harus opt-in per analisis?

## 28. Sumber Rujukan

- OpenAI — GPT-5.6 Sol model: https://developers.openai.com/api/docs/models/gpt-5.6-sol

- OpenAI — Latest model guidance: https://developers.openai.com/api/docs/guides/latest-model

- OpenAI — Structured Outputs: https://developers.openai.com/api/docs/guides/structured-outputs

- OpenAI — Responses API migration: https://developers.openai.com/api/docs/guides/migrate-to-responses

- OpenAI — Data controls: https://developers.openai.com/api/docs/guides/your-data

- Next.js — Progressive Web Apps: https://nextjs.org/docs/app/guides/progressive-web-apps

- Vercel — Express on Vercel: https://vercel.com/docs/frameworks/backend/express

- Upstash — QStash getting started: https://upstash.com/docs/qstash/overall/getstarted

- IDX — Data Services: https://www.idx.co.id/en/products/idx-data-services/

- KSEI — Fasilitas AKSes: https://web.ksei.co.id/education/akses-facility

- Bank Indonesia — BI Rate: https://www.bi.go.id/id/statistik/indikator/bi-rate.aspx

- OJK — Licensing of Investment Advisors: https://ojk.go.id/en/regulasi/Pages/Licensing-of-Investment-Advisors.aspx

- PostgreSQL — Row Security Policies: https://www.postgresql.org/docs/current/ddl-rowsecurity.html

## Lampiran A — Contoh Bentuk Rekomendasi

| **Bagian**              | **Contoh**                                                                                                                    |
|-------------------------|-------------------------------------------------------------------------------------------------------------------------------|
| Action                  | ACCUMULATE_CASH                                                                                                               |
| Nominal tersedia        | Rp200.000                                                                                                                     |
| Alasan utama            | Tidak ada kandidat saham yang lolos minimum lot + fee + cash-buffer; target alokasi juga masih overweight pada aset berisiko. |
| Rencana                 | Tambahkan Rp200.000 ke RDPU tujuan jangka pendek atau kumpulkan hingga threshold pembelian yang ditampilkan.                  |
| Risiko                  | NAB dapat berfluktuasi; data produk harus diperbarui sebelum transaksi.                                                       |
| Confidence              | Medium — data EOD lengkap, tetapi kebutuhan kas bulan depan belum dikonfirmasi.                                               |
| Apa yang mengubah hasil | Budget bertambah, minimum transaksi turun, target/horizon berubah, atau portfolio drift membaik.                              |
