CREATE TABLE "outcome_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"journal_entry_id" uuid,
	"decision_id" uuid,
	"due_on" date NOT NULL,
	"notified_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"thesis_status" text,
	"triggers_checked" boolean,
	"lesson" text,
	"key_version" integer,
	"process" jsonb,
	"outcomes" jsonb,
	"formula_version" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outcome_reviews_source_check" CHECK (num_nonnulls("outcome_reviews"."journal_entry_id", "outcome_reviews"."decision_id") = 1),
	CONSTRAINT "outcome_reviews_completed_check" CHECK (num_nonnulls("outcome_reviews"."completed_at", "outcome_reviews"."thesis_status", "outcome_reviews"."triggers_checked", "outcome_reviews"."process", "outcome_reviews"."outcomes", "outcome_reviews"."formula_version") = case when "outcome_reviews"."completed_at" is null then 0 else 6 end),
	CONSTRAINT "outcome_reviews_thesis_status_check" CHECK ("outcome_reviews"."thesis_status" in ('holds', 'changed', 'broken')),
	CONSTRAINT "outcome_reviews_lesson_check" CHECK (("outcome_reviews"."lesson" is null) = ("outcome_reviews"."key_version" is null) and ("outcome_reviews"."lesson" is null or ("outcome_reviews"."lesson" ~ '^[A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]{64,}$' and "outcome_reviews"."completed_at" is not null))),
	CONSTRAINT "outcome_reviews_facts_check" CHECK (coalesce(jsonb_typeof("outcome_reviews"."process"), 'array') = 'array' and coalesce(jsonb_typeof("outcome_reviews"."outcomes"), 'array') = 'array'),
	CONSTRAINT "outcome_reviews_version_check" CHECK ("outcome_reviews"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "outcome_reviews" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_type_check";--> statement-breakpoint
ALTER TABLE "decision_logs" ADD COLUMN "paused_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "outcome_reviews" ADD CONSTRAINT "outcome_reviews_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outcome_reviews" ADD CONSTRAINT "outcome_reviews_journal_entry_id_journal_entries_id_fk" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outcome_reviews" ADD CONSTRAINT "outcome_reviews_decision_id_decision_logs_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decision_logs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outcome_reviews_user_completed_idx" ON "outcome_reviews" USING btree ("user_id","completed_at");--> statement-breakpoint
CREATE INDEX "outcome_reviews_open_idx" ON "outcome_reviews" USING btree ("user_id","due_on") WHERE "outcome_reviews"."completed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "outcome_reviews_open_entry_unique" ON "outcome_reviews" USING btree ("journal_entry_id") WHERE "outcome_reviews"."completed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "outcome_reviews_open_decision_unique" ON "outcome_reviews" USING btree ("decision_id") WHERE "outcome_reviews"."completed_at" is null;--> statement-breakpoint
CREATE INDEX "outcome_reviews_entry_idx" ON "outcome_reviews" USING btree ("journal_entry_id");--> statement-breakpoint
CREATE INDEX "outcome_reviews_decision_idx" ON "outcome_reviews" USING btree ("decision_id");--> statement-breakpoint
CREATE INDEX "outcome_reviews_key_version_idx" ON "outcome_reviews" USING btree ("key_version");--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_type_check" CHECK ("notifications"."type" in ('price_target', 'stale_price', 'review_due', 'decision_review_due'));--> statement-breakpoint
CREATE TRIGGER outcome_reviews_set_updated_at
BEFORE UPDATE ON public.outcome_reviews
FOR EACH ROW EXECUTE FUNCTION public.iuno_set_updated_at();
--> statement-breakpoint
CREATE TRIGGER outcome_reviews_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.outcome_reviews
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
REVOKE ALL ON TABLE public.outcome_reviews FROM anon, authenticated;
