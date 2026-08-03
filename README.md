# Iuno

Iuno Investment Assistant dikelola sebagai monorepo pnpm + Turborepo.

## Struktur repository

```text
apps/
  web/        # Next.js PWA
docs/         # PRD dan checklist implementasi
packages/     # Shared packages yang akan ditambahkan bertahap
```

Workspace root sudah mencakup `apps/*` dan `packages/*`, sehingga aplikasi API dan shared packages dari PRD dapat ditambahkan tanpa membuat repository Git terpisah.

## Menjalankan project

```bash
corepack enable
pnpm install
pnpm dev
```

Buka `http://localhost:3000`. Perintah lain yang tersedia dari root:

```bash
pnpm lint
pnpm build
pnpm check
```

Untuk menjalankan script frontend secara langsung:

```bash
pnpm --filter @iuno/web dev
```
