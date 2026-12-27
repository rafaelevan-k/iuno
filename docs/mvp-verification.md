# Verifikasi MVP

Apa yang sudah terbukti dari [PRD](Iuno_Investment_Assistant_PRD_v1.0.md) bagian 3.2, 9, 10, dan 26, dengan buktinya. Diperiksa 27 Desember 2026.

| Status | Artinya |
|---|---|
| **Terbukti** | Ada test yang gagal kalau ini tidak lagi benar. Test itu lulus terhadap API dan PostgreSQL sungguhan di komputer uji |
| **Sebagian** | Bagian yang dibuat Iuno terbukti, tetapi ada yang hanya bisa dibuktikan dengan layanan, perangkat, atau orang yang belum tersedia |
| **Belum** | Belum ada buktinya |

Semua bukti berasal dari komputer uji. **Iuno belum pernah berjalan di produksi**, jadi tidak ada satu pun yang terbukti di sana.

## Yang belum terpenuhi

| Apa | Kenapa | Lanjutannya |
|---|---|---|
| Penjelasan AI dari model sungguhan (FR-014, US-02, DoD-4, DoD-6) | Belum ada API key, jadi belum ada model yang lulus gerbang evaluasi. Sampai ada, Iuno menulis penjelasannya sendiri dan Assistant tidak menjawab | BE52 di [TASK.md](../TASK.md) |
| Notifikasi yang benar-benar sampai di ponsel (FR-024) | Baru dikirim ke layanan tiruan, belum ke ponsel sungguhan | FE44 |
| Pembaca layar, Safari, dan ponsel sungguhan (DoD-6) | Uji hanya memakai Chromium dan WebKit di Linux | FE44 |
| Sesi tanpa crash, dan kecepatan bagi pengguna sungguhan (PRD 3.2) | Baru bisa diukur setelah dipakai | BE51, lalu BE53 |
| Berjalan di Supabase dan Vercel | Supabase belum bisa dihubungi dari tempat Iuno dikerjakan, jadi migration yang menunggu belum diterapkan. Project Vercel, Redis, dan QStash belum ada | BE51 |
| Tinjauan ahli hukum dan keuangan | Teks hukum, batas risiko, dan bobot skor adalah keputusan produk. Belum ada ahli yang memeriksanya | Pemilik, sebelum dipakai orang lain |

Semua persyaratan Must yang lain terbukti.

## Persyaratan fungsional

### FR-001 — Profil finansial berversi

**Status:** Terbukti

- `apps/api/src/profile/financial-baselines.integration.test.ts`: "chains three versions and keeps the old ones as they were", "finds the version in effect at a point in time", "leaves a trace of who recorded what"
- `apps/web/features/settings/profile-page.test.tsx`

### FR-002 — Risk assessment

**Status:** Terbukti

- `apps/api/src/profile/risk-assessments.integration.test.ts`: "limits the risk to the lower one of capacity and willingness", "keeps every version as it was"
- `packages/domain/src/profile/risk-assessment.test.ts`: "never sets a limit above the capacity or the willingness, whatever the answers"

### FR-003 — Goal buckets

**Status:** Terbukti

- `apps/api/src/goals/goals.integration.test.ts`: "creates a goal without transactions and plans it at a return of 0%", "pages through goals in order of importance", "replaces a goal only from its latest version"
- `packages/contracts/src/contracts.test.ts`: "turns the goal form into a request and says what is missing"

### FR-004 — Transaction ledger

**Status:** Terbukti

- `apps/web/features/portfolio/transaction-dialog.test.tsx`: "records %s with only what belongs to it", "starts from the entry with all its decimals and names the version it changes"
- `apps/api/src/portfolio/service.integration.test.ts`: "rejects changes based on an older version and leaves the entry alone", "replays a cancellation and ties a key to one entry and method"
- `packages/contracts/src/contracts.test.ts`: "validates portfolio transaction writes and their instrument rules"

Transaksi dibatalkan, bukan dihapus, supaya riwayatnya tetap ada.

### FR-005 — CSV import

**Status:** Terbukti

- `apps/api/src/imports/preview.integration.test.ts`: "tells what every row would do, without touching the ledger or catalog", "remembers one format per source"
- `apps/api/src/imports/commit.integration.test.ts`: "leaves nothing behind when saving fails halfway", "restores the summary exactly when an import is taken back"
- `packages/domain/src/imports/rows.test.ts`: "recognizes usual names once, and leaves the rest open", "reports every unreadable cell of a row together"
- `packages/domain/src/imports/plan.test.ts`: "suspects entries of the ledger from the same day, but not from another"

Contoh CSV asli dari platform transaksi belum pernah dicoba, karena belum ada.

### FR-006 — Holdings engine

**Status:** Terbukti

- `packages/domain/src/portfolio/cost-basis.test.ts`: "builds FIFO lots and includes acquisition charges in cost basis", "consumes the oldest lots and calculates net realized profit"
- `apps/api/src/portfolio/service.integration.test.ts`: "values holdings with the latest market snapshot and separates cash", "records a fund at a four-decimal NAV through staged buys and a redemption"
- `apps/api/src/portfolio/summary.integration.test.ts`: "separates income, fees, and taxes, per instrument and in total", "compares the allocation with the active goals, weighed by their target"

### FR-007 — Instrument catalog

**Status:** Terbukti

- `apps/api/src/instruments/instruments.integration.test.ts`: "stores verified facts and gives them back", "calls everything unknown until somebody verified it", "combines filters"
- `apps/web/features/explore/explore.test.tsx`: "shows what a purchase takes and how far each price can be relied on", "completes what is known, with a source and a date"

### FR-008 — Market snapshot

**Status:** Terbukti

- `apps/api/src/prices/prices.integration.test.ts`: "is stored with its source and values the portfolio at once", "becomes a new version when it is corrected, and the old one stays as it was", "calls a price stale by the age limit of its asset class"
- `packages/db/src/repositories/portfolio.integration.test.ts`: "skips invalid snapshots in favor of the newest usable one", "rejects updates and deletes on immutable records"

Harga otomatis dari EODHD diuji dengan jawaban tiruan; key sungguhan belum pernah dipakai (BE50).

### FR-009 — Watchlist

**Status:** Terbukti

- `apps/api/src/watchlist/watchlist.integration.test.ts`: "keeps why the instrument is followed, and says how far its target is", "tells that a target is reached once the price of that day is stored", "does not flood the user when the price swings around the target"
- `apps/web/features/explore/watchlist.test.tsx`: "starts, shows, and stops watching"

### FR-010 — Recommendation request

**Status:** Terbukti

- `apps/web/features/recommendations/request-page.test.tsx`: "sends every choice", "names every part that is missing, each with its own link"
- `apps/api/src/recommendations/recommendations.integration.test.ts`: "refuses goals and instruments that cannot be used", "starts one job for a request that is sent twice, and tells where the answer is"

### FR-011 — Eligibility engine

**Status:** Terbukti

- `packages/domain/src/eligibility/eligibility.test.ts`: "has a case for every reason", "gives every reason, not only the first", "never breaks a limit"
- `apps/web/features/recommendations/recommendation-detail.test.tsx`: "shows every reason why a candidate was ruled out"

### FR-012 — Quant scoring

**Status:** Terbukti

- `packages/domain/src/scoring/scoring.test.ts`: "shows every measure with its value and the fact behind it", "gives nothing for what is unknown, and says so", "ranks within a kind only"
- `apps/api/src/recommendations/policy.integration.test.ts`: "uses another version only after it is activated, and keeps the old one"

### FR-013 — Nominal optimizer

**Status:** Terbukti

- `packages/domain/src/allocation/allocation.test.ts`: "can be paid, keeps to the lots and limits, and comes nearer to the target", "comes as near to the target as trying every amount does", "says how much is missing when one lot is too much"

### FR-014 — AI explanation

**Status:** Sebagian

- `apps/api/src/recommendations/synthesis.integration.test.ts`: "puts the decision into words, and leaves the decision alone", "asks once more with what was wrong, and takes the second answer", "never spends on a third answer"
- `packages/ai/src/providers/contract.test.ts`
- `apps/e2e/tests/failures.spec.ts`: "without the model Iuno explains its recommendation itself, and a question can be asked again"

**Belum:** Jawabannya selalu dari model tiruan yang patuh. Seberapa baik model sungguhan menulis, dan seberapa sering jawabannya ditolak, belum diketahui.

### FR-015 — Numeric grounding

**Status:** Terbukti

- `packages/ai/src/validation/validate.test.ts`: "finds every single digit that is changed, wherever it stands", "finds a gain that became a loss", "finds a number that belongs to another instrument"
- `packages/ai/evals/gate.test.ts`: "does not pass when it no longer notices %s"
- `apps/api/src/recommendations/synthesis.integration.test.ts`: "never spends on a third answer"

Yang dibuktikan adalah pemeriksanya: jawaban yang salah tidak pernah terbit, siapa pun yang menulisnya.

### FR-016 — Recommendation detail

**Status:** Terbukti

- `apps/web/features/recommendations/recommendation-detail.test.tsx`: "says what to buy, what it costs, and what is left, to the last sen", "opens a claim to the value, formula, source, and time of every fact behind it", "warns once its prices are too old and asks the same again", "keeps what was asked and the versions it was made with"
- `apps/web/features/recommendations/decision-panel.test.tsx`: "shows the limits of the advice where the decision is made"

### FR-017 — Decision log

**Status:** Terbukti

- `apps/api/src/recommendations/decisions.integration.test.ts`: "keeps what was accepted, with the amount that is really used", "adds each new decision and leaves the earlier ones as they were"
- `apps/web/features/recommendations/decision-panel.test.tsx`: "records a rejection only with a reason", "asks when to look again before it puts a decision off"

### FR-018 — Outcome review

**Status:** Terbukti

- `apps/api/src/reviews/outcome-reviews.integration.test.ts`: "scores a careful decision high although it lost money", "gives the same score whatever the price did", "is reviewed on the day until which it was put off"

### FR-019 — Behavior insights

**Status:** Terbukti

- `apps/api/src/behavior/behavior.integration.test.ts`: "shows a pattern with its evidence, and how sure that makes", "does not come back with the same evidence once it is dismissed", "leaves only references once it is deleted, and never comes back with them"

### FR-020 — Scenario analysis

**Status:** Terbukti

- `apps/api/src/scenarios/scenarios.integration.test.ts`: "shows what a fall of the market does to the portfolio, the limits, and the goal", "uses the duration of a bond, and says which bond has none", "shows what a loss of income does to the emergency fund, the plan, and what may be bought", "changes nothing in the database, and never uses the data of another user"
- `packages/domain/src/scenarios/scenarios.test.ts`: "invests less, or catches up after the income is back"

### FR-021 — Offline read

**Status:** Terbukti

- `apps/web/lib/offline/snapshots.test.ts`: "loads what the page did not, up to the last recommendation itself, and nothing twice", "shows the last answer with its own age when %s"
- `apps/web/service-worker/worker.test.ts`: "opens without a connection, whatever the parameters of the page", "opens any recommendation with the page that stands in for all of them"
- `apps/web/features/learn/learn.test.tsx`: "has everything in its HTML already"
- `apps/e2e/tests/offline.spec.ts`: "a transaction that is recorded without a connection survives closing Iuno and arrives once"

### FR-022 — Offline writes

**Status:** Terbukti

- `apps/web/lib/offline/queue.test.ts`: "end up on the server exactly once, as the user left them", "is still there after the browser was closed, in order, and not readable"
- `apps/api/src/sync/sync.integration.test.ts`: "applies a batch once that is sent three times", "finishes a batch that broke off midway, without repeating its first part"
- `apps/e2e/tests/offline.spec.ts`: "a transaction that is recorded without a connection survives closing Iuno and arrives once"

### FR-023 — Conflict resolution

**Status:** Terbukti

- `packages/domain/src/sync/merge.test.ts`: "takes each field from the side that changed it"
- `apps/api/src/sync/sync.integration.test.ts`: "always asks, even when other fields changed", "joins changes to different fields"
- `apps/e2e/tests/offline.spec.ts`: "a transaction that was also changed somewhere else waits for a choice"

### FR-024 — Push notifications

**Status:** Sebagian

- `apps/api/src/push/push.integration.test.ts`: "has everything off until something is turned on", "tells every browser of the user, in general terms", "waits until the quiet hours are over"
- `packages/domain/src/notifications/push-texts.test.ts`: "says nothing private about %s"

**Belum:** Belum ada notifikasi yang dikirim lewat layanan Google, Apple, atau Mozilla sungguhan.

### FR-025 — Export/delete

**Status:** Terbukti

- `apps/api/src/exports/exports.integration.test.ts`: "has everything as JSON and CSV, with readable texts, and stores nothing of that readable", "gives an empty account the same holdings"
- `packages/db/src/account-deletion.integration.test.ts`: "leaves no row about the user in any table, and everything of others as it was"
- `apps/e2e/tests/account.spec.ts`: "everything can be downloaded in one file", "an account can be deleted, kept after all, and is gone when its time has come"

### FR-026 — Audit trail

**Status:** Terbukti

- `apps/api/src/portfolio/service.integration.test.ts`: "audits every change with the user and the request id"
- `apps/api/src/profile/preferences.integration.test.ts`: "records every change in the audit trail"
- `packages/db/src/repositories/portfolio.integration.test.ts`: "audits each ledger change with chained hashes and no financial payload"
- `packages/db/src/roles.integration.test.ts`: "lets neither rewrite what is history"
- `apps/api/src/recommendations/recommendations.integration.test.ts`: "comes to the same purchases after prices, the profile, and the catalog changed"

Rekomendasi dan harga tidak punya catatan perubahan karena keduanya tidak bisa diubah. Setiap rekomendasi menyimpan versi kebijakan, rumus, dan prompt yang dipakai.

### FR-027 — Admin health

**Status:** Terbukti

- `apps/api/src/health/health.integration.test.ts`: "counts per source how old the prices in use are", "lists what was given up with a code and a trace, and tries it once more", "says when the budget is used up"
- `apps/web/features/system-health/system-health.test.tsx`: "says what each problem means for the user and what helps"

## User story

### US-01 — Rekomendasi yang benar-benar dapat dibeli

**Status:** Terbukti

- `apps/web/features/recommendations/recommendation-detail.test.tsx`: "tells of every candidate what the smallest purchase takes, and how old its price is", "says how much has to be saved, also when the time is unknown"
- `packages/domain/src/allocation/allocation.test.ts`: "needs exactly the money that it asks for", "does not plan a purchase that a small rise of the price makes impossible"
- `apps/api/src/recommendations/recommendations.integration.test.ts`: "saves up when the smallest purchase is within reach but not yet affordable"

### US-02 — Mengapa RDO masih layak dipertahankan atau perlu ditinjau

**Status:** Sebagian

- `packages/domain/src/instruments/comparison.test.ts`: "warns about another category or benchmark"
- `apps/web/features/explore/comparison.test.tsx`: "puts the same facts next to each other, in the order of the address", "warns when they are meant for something else, and still compares"
- `apps/web/features/assistant/assistant.test.tsx`: "keeps facts, conclusions, assumptions, and what is missing apart"
- `apps/api/src/assistant/assistant.integration.test.ts`: "is put next to what can be compared over the same days, and nothing else", "only names what would end a reason to hold for a question about a holding"
- `packages/ai/src/validation/validate-assistant.test.ts`: "wants to know what would end the reason to hold something, for a holding only"

**Belum:** Perbandingannya jalan tanpa AI. Jawaban "kenapa" ditulis model AI, dan model sungguhan belum ada yang dinilai.

### US-03 — Mencatat transaksi saat offline

**Status:** Terbukti

- `apps/web/lib/offline/sealed.test.ts`: "shows nothing of the text, and never looks the same twice", "has a key that no script can read"
- `apps/web/features/portfolio/waiting-transactions.test.tsx`: "keeps a new transaction apart from the totals until the server has it"
- `apps/web/lib/offline/queue.test.ts`: "end up on the server exactly once, as the user left them"

### US-04 — Mengoreksi asumsi tentang perilaku

**Status:** Terbukti

- `apps/web/features/behavior/behavior.test.tsx`: "shows what was seen, how sure that is, what it means, and what it rests on", "can be called wrong, and be brought back as it was", "can be corrected by leaving evidence out", "can be removed, after a question"
- `apps/api/src/behavior/behavior.integration.test.ts`: "can go on with less evidence, and leaves that out for good", "tells in the audit trail that something was said about it", "is not held back by a pattern that is wrong or switched off"

## Definition of Done

### DoD-1 — Onboarding sampai ringkasan portofolio bisa diselesaikan

**Status:** Terbukti

- `apps/e2e/tests/main-flow.spec.ts`: "from a new account to a reviewed decision", "from nothing at all to a first decision, without the help of AI"

Keduanya berjalan di layar 1440 px, Pixel 7, dan iPhone 15 (WebKit).

### DoD-2 — Data kandidat punya sumber, umur, mutu, minimum, dan salinan saat itu

**Status:** Terbukti

- `apps/api/src/recommendations/recommendations.integration.test.ts`: "considers buying what fits, with its reasons, alternatives, and limits", "notices when what is stored is not what was calculated"
- `apps/web/features/explore/explore.test.tsx`: "shows what a purchase takes and how far each price can be relied on"

### DoD-3 — Hanya rekomendasi yang bisa dijalankan, atau saran jelas untuk tidak membeli

**Status:** Terbukti

- `packages/domain/src/allocation/allocation.test.ts`: "can be paid, keeps to the lots and limits, and comes nearer to the target"
- `apps/api/src/recommendations/recommendations.integration.test.ts`: "saves up when the smallest purchase is within reach but not yet affordable", "holds when nothing passes the limits", "says that it does not know when the data of every candidate is incomplete"
- `apps/web/features/recommendations/recommendation-detail.test.tsx`: "knows every action"

### DoD-4 — Semua keluaran AI mengikuti skema dan lulus pemeriksaan angka

**Status:** Sebagian

- `packages/ai/src/validation/validate.test.ts`: "finds every single digit that is changed, wherever it stands"
- `packages/ai/src/validation/validate-assistant.test.ts`: "refuses what is not in the shape that was asked for", "wants proof, unless it says that there is none"
- `packages/ai/evals/gate.test.ts`: "only let a model through that failed nothing"

**Belum:** Yang tidak lulus memang tidak pernah terbit, tetapi belum ada keluaran model sungguhan yang diperiksa.

### DoD-5 — Baca, catat, dan kirim lulus saat koneksi putus, diulang, dan bentrok

**Status:** Terbukti

- `apps/e2e/tests/offline.spec.ts`: "a transaction that is recorded without a connection survives closing Iuno and arrives once", "a transaction that was also changed somewhere else waits for a choice"
- `apps/web/lib/offline/queue.test.ts`: "end up on the server exactly once, as the user left them"

### DoD-6 — Keamanan, privasi, aksesibilitas, performa, cadangan, dan evaluasi AI

**Status:** Sebagian

- `packages/db/src/roles.integration.test.ts`: "shows the API the rows of the signed-in user, and nobody else's"
- `apps/web/lib/telemetry.test.tsx`: "tells nothing that a user would not want to see elsewhere, whatever goes wrong"
- `apps/web/app/accessibility.test.tsx`: "with something in it", "without any data", "while the API fails"
- `apps/api/src/testing/performance/performance.concurrency.test.ts`: "is the same when there is more data"
- `apps/api/src/testing/restore/restore.concurrency.test.ts`: "costs nothing that was in the backup: the same totals, the same decisions, and the same login"

| Bagian | Hasil |
|---|---|
| Keamanan dan privasi | Setiap ancaman tinggi di [model ancaman](threat-model.md) punya mitigasi dan test |
| Aksesibilitas | Tidak ada pelanggaran serius menurut axe, dan semua alur bisa diselesaikan dengan keyboard ([laporan](accessibility-report.md)) |
| Performa | Ringkasan p75 2,4 detik di simulasi 4G ([hasil](web-performance.md)), dan setiap rute API di bawah batasnya dengan data lima tahun ([hasil](api-performance.md)) |
| Cadangan | 379.420 baris dipulihkan dengan isi yang sama persis ([cara dan hasil](backup.md)) |
| Evaluasi AI | Gerbangnya ada dan menolak setiap jawaban yang sengaja dibuat salah ([cara kerjanya](ai.md)) |

**Belum:** Belum ada model AI yang lulus gerbangnya. Pembaca layar dan ponsel sungguhan belum dicoba, dan pemulihan ke project Supabase sungguhan juga belum.

### DoD-7 — Tidak ada auto-trading, dan batas nasihatnya terlihat

**Status:** Terbukti

- `apps/api/src/mvp-verification.test.ts`: "talks to nobody who could trade"
- `apps/web/features/recommendations/decision-panel.test.tsx`: "shows the limits of the advice where the decision is made", "accepts with another amount than proposed, and only after the user confirms who buys"

### DoD-8 — Runbook

**Status:** Terbukti

- `apps/api/src/runbooks.integration.test.ts`: "name only commands and pages that are there", "say what is seen, what to check, what to do, and how to be sure: $path"

Isinya ada di [runbooks](runbooks/README.md).

## Sasaran enam bulan

| Sasaran (PRD 3.2) | Hasil | Status |
|---|---|---|
| Profil wajib lengkap ≥ 95% sebelum ada rekomendasi nominal | 100%: permintaan ditolak sampai semuanya lengkap | Terbukti |
| 100% rekomendasi lolos minimum dan budget | 100% dari 3.000 kasus acak di test pengalokasi | Terbukti |
| 100% rekomendasi menyimpan data, versi rumus, dan versi prompt | Kolomnya wajib diisi, dan hasilnya bisa dihitung ulang dari yang tersimpan | Terbukti |
| Umur data tampil di 100% kartu rekomendasi | Tampil di hasil, riwayat, dan Ringkasan | Terbukti |
| Ringkasan p75 < 2,5 detik di 4G wajar | 2,4 detik di simulasi, 3,8 detik di 4G lambat | Sebagian: belum di ponsel sungguhan |
| Analisis AI p75 < 20 detik, dengan status progres | Status progres ada. Lamanya tergantung model, dan belum ada yang diukur | Sebagian |
| Sesi tanpa crash ≥ 99,5% | Penghitungnya ada, tetapi belum ada pemakaian | Belum |
| Catatan offline kembali ≥ 99% | 300 dari 300 perubahan sampai tepat sekali, walau kebanyakan pengiriman terputus | Terbukti |

## Pemeriksaan aplikasi

Dilakukan 27 Desember 2026 pada build produksi, dengan akun yang sudah terisi.

| Pemeriksaan | Hasil |
|---|---|
| Pengguna baru dari daftar sampai keputusan pertama, di ponsel dan desktop | Selesai tanpa jalan buntu. Yang diperbaiki ada di bawah, dan alurnya sekarang menjadi test |
| Setiap tautan diikuti sampai tidak ada alamat baru | Tidak ada tautan mati. Sekarang diperiksa test "no link leads to a page or a part of one that is not there" |
| Setiap tombol di setiap halaman ditekan, sekitar 205 per layar | Satu tidak menunjukkan apa-apa di layar lebar, dan sudah diperbaiki. Tombol mati yang sengaja dipasang ikut ketahuan |
| Data contoh, TODO, dan "segera hadir" dicari di kode | Hanya satu contoh, di halaman depan, dan disebut contoh |

Yang ditemukan dan diperbaiki:

- Pengguna baru dengan katalog kosong baru diberi tahu setelah analisisnya selesai. Sekarang formulirnya mengatakan itu lebih dulu, dengan tautan ke katalog.
- Kalau tidak ada kandidat yang bisa dinilai karena datanya kurang, alasannya tersembunyi di daftar yang tertutup. Sekarang daftarnya terbuka.
- Hasil rekomendasi tidak menyebut pembelian terkecil, kelipatan, dan waktu harga untuk setiap kandidat (US-01).
- Kartu di riwayat dan Ringkasan tidak menyebut umur harga yang dipakai (PRD 3.2).
- "Ubah data" di Assistant memindahkan fokus ke panel di sebelahnya, tetapi di layar lebar itu tidak terlihat. Sekarang panelnya diberi garis.
- Test halaman menerima halaman 404 sebagai halaman yang berhasil dibuka.

## Mengulang pemeriksaan ini

```bash
pnpm check                 # lint, tipe, semua test, dan build
pnpm e2e                   # alur di tiga perangkat
pnpm perf:api              # kecepatan setiap rute
pnpm db:rehearse-restore   # cadangan dan pemulihan
pnpm ai:eval               # gerbang evaluasi AI dengan jawaban rekaman
```

Test `apps/api/src/mvp-verification.test.ts` gagal kalau sebuah persyaratan PRD tidak ada di sini, atau test yang disebut tidak ada lagi.
