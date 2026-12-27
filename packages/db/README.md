# Iuno database package

This package contains the reviewed Drizzle/PostgreSQL schema for Iuno's core
entities. The first migration creates 20 related tables, exact decimal money
columns, timezone-aware timestamps, immutable point-in-time facts/snapshots,
and a hash-only audit trail.

The Codex Supabase plugin is connected to project `your-project-ref` in
Singapore (`ap-southeast-1`). Migration `iuno_core_schema` was applied on
3 August 2026 and verified against PostgreSQL 17.6. Plugin access lets Codex
inspect and migrate the database, but it does not expose the database password
to the local Express process.

## Access model

Every application table is in `public` with RLS enabled. The first migration
revokes all table privileges from `anon` and `authenticated`, and no policy is
for either: browsers never talk to the database. Do not add permissive policies
merely to silence an advisor.

The policies are for three roles of our own, none of which can change the schema
or get around RLS:

- `iuno_api` reaches the rows of the user that a transaction names. Use
  `client.forUser(userId)`; `client.db` is for what comes before sign-in.
- `iuno_worker` runs the jobs, for everybody, without secrets for signing in.
- `iuno_purger` owns the function that deletes an account. Nobody can become it;
  see [docs/account-deletion.md](../../docs/account-deletion.md).

The owner of the tables is not subject to RLS. What each role may do, how to
switch to them, and what a new table needs is in
[docs/database-roles.md](../../docs/database-roles.md).

The `users` table stores provider-neutral `identity_provider` and
`identity_subject` values. A later auth migration can bind those identities to
Supabase Auth or another provider without rewriting the financial foreign keys.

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

After a reviewed schema change is added under `src/schema`:

```bash
pnpm db:generate
pnpm db:check
pnpm db:migrate
```

Inspect generated SQL before running `pnpm db:migrate`. To inspect the database
interactively, run `pnpm db:studio`; this also requires the migration URL.

The initial migration contains reviewed custom SQL after the Drizzle-generated
DDL for updated-at triggers, immutable snapshot/fact guards, audit capture, and
least-privilege grants. Preserve that custom section when regenerating or
rebasing migrations.

The remote `drizzle.__drizzle_migrations` table is baselined to local migration
timestamp `1785759308924`. Supabase migration history separately records
`iuno_core_schema` and `register_drizzle_baseline`; both histories were verified
after deployment so `pnpm db:migrate` will not recreate the initial tables.

## Changing user data

Run every change to user-owned data in `withUserTransaction`. It makes the change
atomic and stamps its audit events with the actor and trace ID. Use only the
handle it passes in: the runtime pool has one connection, so a query on the outer
client would wait for the transaction forever.

Ledger changes go through `PortfolioRepository.withLedgerTransaction`, which also
takes a per-user advisory lock so that a check and its write cannot interleave
with another change.

## Integration tests

`@iuno/db/testing` starts an in-process PostgreSQL (PGlite), creates the objects
Supabase normally provides, and applies every migration from scratch. It needs
no `.env`, Docker, or network. Everything runs as `iuno_owner`, which like
`postgres` at Supabase owns the database but is no superuser, so a statement that
lacks a privilege there fails in the tests too:

```ts
const database = await createTestDatabase(); // once per test file
await database.reset(); // between tests
await database.close();
```

PGlite is pinned to 0.4.x because that line ships PostgreSQL 17, the same major
version as the Supabase project; newer releases ship 18 or 19. A test fails if
the major version changes. PGlite has a single connection. For behavior that
needs several, `createTestDatabaseServer` from `@iuno/db/testing/server` starts a
real temporary PostgreSQL 17 server; it takes about ten seconds.

## Maintenance

To list active ledger entries that look like accidental duplicates, run
`pnpm db:find-duplicates`. It reads the database configured in `DATABASE_URL`
inside a read-only transaction and never changes data.
