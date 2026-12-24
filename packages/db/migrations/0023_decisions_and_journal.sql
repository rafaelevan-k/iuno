ALTER TABLE "decision_logs" ADD COLUMN "review_on" date;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD COLUMN "instrument_id" uuid;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD COLUMN "transaction_id" uuid;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD COLUMN "key_version" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "recommendation_id" uuid;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_transaction_id_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."transactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_recommendation_id_recommendations_id_fk" FOREIGN KEY ("recommendation_id") REFERENCES "public"."recommendations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "journal_entries_instrument_idx" ON "journal_entries" USING btree ("instrument_id");--> statement-breakpoint
CREATE INDEX "journal_entries_transaction_idx" ON "journal_entries" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "journal_entries_key_version_idx" ON "journal_entries" USING btree ("key_version");--> statement-breakpoint
CREATE INDEX "transactions_recommendation_idx" ON "transactions" USING btree ("recommendation_id");--> statement-breakpoint
ALTER TABLE "decision_logs" ADD CONSTRAINT "decision_logs_accept_check" CHECK ("decision_logs"."decision" = 'accept' or "decision_logs"."actual_amount" is null);--> statement-breakpoint
ALTER TABLE "decision_logs" ADD CONSTRAINT "decision_logs_reason_check" CHECK ("decision_logs"."decision" = 'accept' or "decision_logs"."reason" is not null);--> statement-breakpoint
ALTER TABLE "decision_logs" ADD CONSTRAINT "decision_logs_review_check" CHECK (("decision_logs"."decision" = 'defer') = ("decision_logs"."review_on" is not null));--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_encrypted_check" CHECK ("journal_entries"."thesis" ~ '^[A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]{64,}$' and coalesce("journal_entries"."emotion" ~ '^[A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]{64,}$', true) and coalesce("journal_entries"."expectation" ~ '^[A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]{64,}$', true));--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_version_check" CHECK ("journal_entries"."version" >= 1 and "journal_entries"."key_version" >= 1);--> statement-breakpoint
CREATE TRIGGER decision_logs_are_immutable
BEFORE UPDATE OR DELETE ON public.decision_logs
FOR EACH ROW EXECUTE FUNCTION public.iuno_reject_immutable_change();
--> statement-breakpoint
-- Replacing the key changes nothing that the user wrote, so it must not look like an edit.
DROP TRIGGER journal_entries_set_updated_at ON public.journal_entries;
--> statement-breakpoint
CREATE TRIGGER journal_entries_set_updated_at
BEFORE UPDATE ON public.journal_entries
FOR EACH ROW WHEN (OLD.version IS DISTINCT FROM NEW.version)
EXECUTE FUNCTION public.iuno_set_updated_at();
