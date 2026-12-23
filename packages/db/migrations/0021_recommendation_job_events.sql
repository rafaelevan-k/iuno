CREATE TABLE "recommendation_job_events" (
	"recommendation_request_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"type" text NOT NULL,
	"stage" text,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recommendation_job_events_pk" PRIMARY KEY("recommendation_request_id","sequence"),
	CONSTRAINT "recommendation_job_events_sequence_check" CHECK ("recommendation_job_events"."sequence" > 0),
	CONSTRAINT "recommendation_job_events_type_check" CHECK ("recommendation_job_events"."type" in ('stage', 'retrying', 'completed', 'failed', 'cancelled')),
	CONSTRAINT "recommendation_job_events_stage_check" CHECK (("recommendation_job_events"."type" = 'stage') = ("recommendation_job_events"."stage" is not null) and coalesce("recommendation_job_events"."stage" in ('data', 'eligibility', 'scoring', 'allocation', 'explanation', 'validation'), true)),
	CONSTRAINT "recommendation_job_events_reason_check" CHECK (("recommendation_job_events"."type" in ('retrying', 'failed')) = ("recommendation_job_events"."reason" is not null) and coalesce("recommendation_job_events"."reason" in ('timeout', 'error'), true))
);
--> statement-breakpoint
ALTER TABLE "recommendation_job_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "recommendation_job_events" ADD CONSTRAINT "recommendation_job_events_request_fk" FOREIGN KEY ("recommendation_request_id") REFERENCES "public"."recommendation_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
REVOKE ALL ON TABLE public.recommendation_job_events FROM anon, authenticated;
