# Iuno database package

This package is the Drizzle/PostgreSQL foundation for the Supabase project. It
does not contain product tables yet; tables and repositories will be added one
domain at a time after the auth ownership model is decided.

The Codex Supabase plugin is connected to project `jjwthgfjdmzwjgrhxjdr` in
Singapore (`ap-southeast-1`). A read-only setup audit on 3 August 2026 confirmed
that the project is healthy, PostgreSQL queries work, and no application tables
or migrations exist yet. Plugin access lets Codex inspect and migrate the
database, but it does not expose the database password to the local Express
process.

## Configure Supabase connections

1. Copy the root `.env.example` file to `.env`.
2. Open the Supabase project dashboard and choose **Connect**.
3. Set `DATABASE_URL` to the transaction pooler URL (port `6543`) for
   Vercel/serverless runtime traffic. Prepared statements are disabled by the
   client factory for transaction mode compatibility.
4. Set `DATABASE_MIGRATION_URL` to the direct connection URL (port `5432`) if
   your network supports IPv6. Otherwise, use the session pooler URL on port
   `5432`.
5. URL-encode special characters in the database password.

The project ref and direct database host are already filled in. Replace
`POOLER_HOST_FROM_SUPABASE_CONNECT` and `URL_ENCODED_PASSWORD` with the exact
values shown in the dashboard. Do not send the password through chat.

Never commit `.env`, expose either database URL to the browser, or use the
transaction pooler URL for migrations.

## Migration workflow

After a reviewed schema is added under `src/schema`:

```bash
pnpm db:generate
pnpm db:check
pnpm db:migrate
```

Inspect generated SQL before running `pnpm db:migrate`. To inspect the database
interactively, run `pnpm db:studio`; this also requires the migration URL.
