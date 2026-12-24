CREATE TABLE "ai_usage_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"recommendation_request_id" uuid,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"outcome" text DEFAULT 'running' NOT NULL,
	"problems" text[] DEFAULT '{}'::text[] NOT NULL,
	"reserved_cost" numeric(20, 2) NOT NULL,
	"cost" numeric(20, 2),
	"cost_usd" numeric(20, 12),
	"idr_per_usd" numeric(20, 2) NOT NULL,
	"input_tokens" integer,
	"cached_input_tokens" integer,
	"cache_write_tokens" integer,
	"output_tokens" integer,
	"reasoning_tokens" integer,
	"duration_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "ai_usage_events_purpose_check" CHECK ("ai_usage_events"."purpose" in ('recommendation')),
	CONSTRAINT "ai_usage_events_outcome_check" CHECK (("ai_usage_events"."outcome" = 'running') = ("ai_usage_events"."completed_at" is null)),
	CONSTRAINT "ai_usage_events_cost_check" CHECK ("ai_usage_events"."reserved_cost" >= 0 and coalesce("ai_usage_events"."cost" >= 0 and "ai_usage_events"."cost_usd" >= 0, "ai_usage_events"."cost" is null and "ai_usage_events"."cost_usd" is null)),
	CONSTRAINT "ai_usage_events_tokens_check" CHECK (num_nulls("ai_usage_events"."input_tokens", "ai_usage_events"."cached_input_tokens", "ai_usage_events"."cache_write_tokens", "ai_usage_events"."output_tokens", "ai_usage_events"."reasoning_tokens") in (0, 5) and least("ai_usage_events"."input_tokens", "ai_usage_events"."cached_input_tokens", "ai_usage_events"."cache_write_tokens", "ai_usage_events"."output_tokens", "ai_usage_events"."reasoning_tokens", "ai_usage_events"."duration_ms", 0) >= 0)
);
--> statement-breakpoint
ALTER TABLE "ai_usage_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "recommendations" ADD COLUMN "ai_provider" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "recommendations" ADD COLUMN "ai_output_version" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "ai_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage_events" ADD CONSTRAINT "ai_usage_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage_events" ADD CONSTRAINT "ai_usage_events_request_fk" FOREIGN KEY ("recommendation_request_id") REFERENCES "public"."recommendation_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_events_user_created_idx" ON "ai_usage_events" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_usage_events_request_idx" ON "ai_usage_events" USING btree ("recommendation_request_id");--> statement-breakpoint
REVOKE ALL ON TABLE public.ai_usage_events FROM anon, authenticated;
