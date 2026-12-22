# Database migrations

Drizzle Kit writes reviewed, generated SQL migrations to this directory. The
initial `0000_iuno_core_schema.sql` migration was applied to Supabase as remote
migration `iuno_core_schema`. Remote migration `register_drizzle_baseline`
registers this file in Drizzle's own private migration history so later
`db:migrate` runs start after migration `0000`.

Migration `0001_audit_actor_fallback` makes the audit trigger safely default
to the `system` actor when no request or worker actor context has been set.

Migration `0004_auth_accounts` adds the sign-in tables (`auth_*`) and the
`users.auth_user_id` column that connects an account to its financial data.

Migration `0005_financial_baseline_versions` marks calculated emergency-fund
targets and lets a financial profile version change only by being closed.

Migration `0006_risk_assessment_versions` applies the same rule to risk
assessments, through the shared trigger function `iuno_allow_only_closing`, and
stores the highest instrument risk level that each assessment allows.

Migration `0007_goal_versions` adds the version that goals are compared by and
ties their archived status to the time of archiving.

Migration `0008_consents_settings_onboarding` adds the append-only `consents`
log, one row of `user_settings`, and one row of `onboarding_progress` per user.

Migration `0009_transaction_imports` adds the tables for CSV imports and
`transactions.import_batch_id`. Existing transactions keep an empty value.

Do not place credentials here. Generate a migration only after adding or
changing a schema under `src/schema`, inspect its SQL, and then apply it using
the migration connection configured through `DATABASE_MIGRATION_URL`.
