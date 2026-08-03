# Database migrations

Drizzle Kit writes reviewed, generated SQL migrations to this directory.

Do not place credentials here. Generate a migration only after adding or
changing a schema under `src/schema`, inspect its SQL, and then apply it using
the migration connection configured through `DATABASE_MIGRATION_URL`.
