CREATE TABLE "sync_changes" (
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"change_number" bigint NOT NULL,
	CONSTRAINT "sync_changes_entity_type_entity_id_pk" PRIMARY KEY("entity_type","entity_id"),
	CONSTRAINT "sync_changes_entity_type_check" CHECK ("sync_changes"."entity_type" in ('transaction', 'journal_entry')),
	CONSTRAINT "sync_changes_number_check" CHECK ("sync_changes"."change_number" >= 1)
);
--> statement-breakpoint
ALTER TABLE "sync_changes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sync_operations" ALTER COLUMN "payload" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sync_operations" ADD COLUMN "key_version" integer;--> statement-breakpoint
ALTER TABLE "sync_operations" ADD COLUMN "outcome" text;--> statement-breakpoint
ALTER TABLE "sync_operations" ADD COLUMN "entity_version" integer;--> statement-breakpoint
ALTER TABLE "sync_changes" ADD CONSTRAINT "sync_changes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sync_changes_user_number_uidx" ON "sync_changes" USING btree ("user_id","change_number");--> statement-breakpoint
ALTER TABLE "sync_operations" ADD CONSTRAINT "sync_operations_entity_type_check" CHECK ("sync_operations"."entity_type" in ('transaction', 'journal_entry'));--> statement-breakpoint
ALTER TABLE "sync_operations" ADD CONSTRAINT "sync_operations_outcome_check" CHECK (("sync_operations"."status" = 'completed') = ("sync_operations"."outcome" is not null) and ("sync_operations"."status" = 'completed') = ("sync_operations"."completed_at" is not null) and coalesce("sync_operations"."outcome" in ('applied', 'merged', 'server_kept', 'custom'), true));--> statement-breakpoint
ALTER TABLE "sync_operations" ADD CONSTRAINT "sync_operations_encrypted_check" CHECK (("sync_operations"."key_version" is not null) = ("sync_operations"."entity_type" = 'journal_entry' and "sync_operations"."payload" is not null) and ("sync_operations"."key_version" is null or coalesce("sync_operations"."payload" - 'sealed' = '{}'::jsonb and "sync_operations"."payload" ->> 'sealed' ~ '^[A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]{64,}$', false)));--> statement-breakpoint
-- The lock is held until the change is committed. Without it a higher number could
-- become visible before a lower one, which a device that asks in between would never see.
CREATE FUNCTION public.iuno_note_sync_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
	PERFORM pg_advisory_xact_lock(hashtextextended('iuno:sync-changes:' || NEW.user_id::text, 0));
	INSERT INTO public.sync_changes (entity_type, entity_id, user_id, change_number)
	VALUES (
		TG_ARGV[0],
		NEW.id,
		NEW.user_id,
		(SELECT coalesce(max(known.change_number), 0) + 1 FROM public.sync_changes AS known WHERE known.user_id = NEW.user_id)
	)
	ON CONFLICT (entity_type, entity_id) DO UPDATE SET change_number = EXCLUDED.change_number;
	RETURN NULL;
END;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.iuno_note_sync_change() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
INSERT INTO public.sync_changes (entity_type, entity_id, user_id, change_number)
SELECT existing.entity_type, existing.id, existing.user_id, row_number() OVER (PARTITION BY existing.user_id ORDER BY existing.updated_at, existing.id)
FROM (
	SELECT 'transaction' AS entity_type, id, user_id, updated_at FROM public.transactions
	UNION ALL
	SELECT 'journal_entry' AS entity_type, id, user_id, updated_at FROM public.journal_entries
) AS existing;
--> statement-breakpoint
CREATE TRIGGER transactions_note_sync_insert
AFTER INSERT ON public.transactions
FOR EACH ROW EXECUTE FUNCTION public.iuno_note_sync_change('transaction');
--> statement-breakpoint
CREATE TRIGGER transactions_note_sync_update
AFTER UPDATE ON public.transactions
FOR EACH ROW WHEN (OLD.version IS DISTINCT FROM NEW.version)
EXECUTE FUNCTION public.iuno_note_sync_change('transaction');
--> statement-breakpoint
CREATE TRIGGER journal_entries_note_sync_insert
AFTER INSERT ON public.journal_entries
FOR EACH ROW EXECUTE FUNCTION public.iuno_note_sync_change('journal_entry');
--> statement-breakpoint
CREATE TRIGGER journal_entries_note_sync_update
AFTER UPDATE ON public.journal_entries
FOR EACH ROW WHEN (OLD.version IS DISTINCT FROM NEW.version)
EXECUTE FUNCTION public.iuno_note_sync_change('journal_entry');
--> statement-breakpoint
REVOKE ALL ON TABLE public.sync_changes FROM anon, authenticated;
