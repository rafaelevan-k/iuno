CREATE TABLE "product_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"duration_ms" integer,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_events_name_check" CHECK ("product_events"."name" in ('app_started', 'app_crashed', 'dashboard_shown', 'recommendation_opened')),
	CONSTRAINT "product_events_duration_check" CHECK (("product_events"."duration_ms" is not null) = ("product_events"."name" = 'dashboard_shown') and coalesce("product_events"."duration_ms" between 0 and 600000, true))
);
--> statement-breakpoint
ALTER TABLE "product_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_usage_events" ADD COLUMN "trace_id" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "trace_id" text;--> statement-breakpoint
ALTER TABLE "product_events" ADD CONSTRAINT "product_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "product_events_subject_uidx" ON "product_events" USING btree ("user_id","name","subject_id");--> statement-breakpoint
CREATE INDEX "product_events_occurred_idx" ON "product_events" USING btree ("occurred_at");--> statement-breakpoint
REVOKE ALL ON TABLE public.product_events FROM anon, authenticated;
