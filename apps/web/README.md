# Iuno Interface

Frontend foundation untuk **Iuno Investment Assistant** berdasarkan PRD v1.0. Dibangun dengan Next.js 16 App Router, React 19, dan TypeScript.

## Menjalankan aplikasi

```bash
pnpm install
pnpm dev
```

Buka `http://localhost:3000`. Dashboard produk tersedia di `http://localhost:3000/dashboard`.

## Struktur frontend

```text
app/
  (product)/              # Route group dengan application shell
    dashboard/            # Ringkasan investasi
    portfolio/            # Holdings, transaksi, performance
    explore/              # Katalog dan perbandingan instrumen
    assistant/            # Analisis dan grounded explanation
    recommendations/[id]/ # Decision brief lengkap
    behavior/             # Journal dan behavior insights
    goals/                # Goal buckets
    settings/             # Profil, privacy, budget, export/delete
    system-health/        # Freshness, sync, job, AI usage
  onboarding/             # Consent, baseline, risk, goals, import
  manifest.ts             # PWA manifest
components/
  app-shell/              # Sidebar, topbar, mobile navigation
  module-page/            # Pola layar domain yang konsisten
features/
  dashboard/              # Dashboard-specific UI dan interaksi
  assistant/              # Assistant-specific UI dan interaksi
  onboarding/             # Langkah onboarding dan persetujuan; teksnya dari docs/legal
lib/
  api/                    # Panggilan REST yang dicek dengan @iuno/contracts
  queries/                # Cache dan perubahan data (TanStack Query)
  navigation.ts           # Information architecture utama
```

Struktur ini memisahkan routing, komponen global, dan feature UI. Frontend berada di workspace `apps/web`; kontrak API bersama akan berasal dari `packages/contracts`.

## Design direction

Palet inti memakai biru Iuno, putih cahaya bulan, dan hitam malam. Elemen khasnya adalah **lunar allocation orbit**, sementara data finansial tetap memakai layout yang tenang, rapat, dan mudah ditelusuri.

## Status foundation

- Seluruh route information architecture PRD sudah tersedia.
- Dashboard dan onboarding sudah responsif.
- Manifest PWA dan maskable SVG icon tersedia.
- UI memakai mock data terpisah dan siap diganti client API.
- Belum termasuk autentikasi, API nyata, service worker/offline queue, IndexedDB, atau chart library.

## Verifikasi

```bash
pnpm lint
pnpm build
```
