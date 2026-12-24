CREATE TABLE "assistant_message_events" (
	"message_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"type" text NOT NULL,
	"stage" text,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assistant_message_events_pk" PRIMARY KEY("message_id","sequence"),
	CONSTRAINT "assistant_message_events_sequence_check" CHECK ("assistant_message_events"."sequence" > 0),
	CONSTRAINT "assistant_message_events_type_check" CHECK ("assistant_message_events"."type" in ('stage', 'retrying', 'completed', 'failed', 'cancelled')),
	CONSTRAINT "assistant_message_events_stage_check" CHECK (("assistant_message_events"."type" = 'stage') = ("assistant_message_events"."stage" is not null) and coalesce("assistant_message_events"."stage" in ('data', 'answer'), true)),
	CONSTRAINT "assistant_message_events_reason_check" CHECK (("assistant_message_events"."type" in ('retrying', 'failed')) = ("assistant_message_events"."reason" is not null))
);
--> statement-breakpoint
ALTER TABLE "assistant_message_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "assistant_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"thread_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"failure" text,
	"question" text NOT NULL,
	"data_kinds" text[] NOT NULL,
	"instrument_id" uuid,
	"sent" text,
	"uses_journal" boolean DEFAULT false NOT NULL,
	"answer" text,
	"key_version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "assistant_messages_thread_position_unique" UNIQUE("thread_id","position"),
	CONSTRAINT "assistant_messages_position_check" CHECK ("assistant_messages"."position" >= 1 and "assistant_messages"."key_version" >= 1),
	CONSTRAINT "assistant_messages_status_check" CHECK ("assistant_messages"."status" in ('pending', 'running', 'completed', 'failed', 'cancelled')),
	CONSTRAINT "assistant_messages_end_check" CHECK (("assistant_messages"."status" in ('pending', 'running')) = ("assistant_messages"."completed_at" is null) and ("assistant_messages"."status" = 'failed') = ("assistant_messages"."failure" is not null) and ("assistant_messages"."status" = 'completed') = ("assistant_messages"."answer" is not null)),
	CONSTRAINT "assistant_messages_data_kinds_check" CHECK ("assistant_messages"."data_kinds" <@ array['portfolio', 'goals', 'finances', 'risk_profile', 'journal']::text[]),
	CONSTRAINT "assistant_messages_encrypted_check" CHECK ("assistant_messages"."question" ~ '^[A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]{64,}$' and coalesce("assistant_messages"."sent" ~ '^[A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]{64,}$', true) and coalesce("assistant_messages"."answer" ~ '^[A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]{64,}$', true))
);
--> statement-breakpoint
ALTER TABLE "assistant_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "assistant_threads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_asked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assistant_threads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_usage_events" DROP CONSTRAINT "ai_usage_events_purpose_check";--> statement-breakpoint
ALTER TABLE "ai_usage_events" ADD COLUMN "assistant_message_id" uuid;--> statement-breakpoint
ALTER TABLE "assistant_message_events" ADD CONSTRAINT "assistant_message_events_message_fk" FOREIGN KEY ("message_id") REFERENCES "public"."assistant_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_messages" ADD CONSTRAINT "assistant_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_messages" ADD CONSTRAINT "assistant_messages_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_messages" ADD CONSTRAINT "assistant_messages_thread_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."assistant_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_threads" ADD CONSTRAINT "assistant_threads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assistant_messages_unfinished_unique" ON "assistant_messages" USING btree ("thread_id") WHERE "assistant_messages"."status" in ('pending', 'running');--> statement-breakpoint
CREATE INDEX "assistant_messages_user_idx" ON "assistant_messages" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "assistant_messages_instrument_idx" ON "assistant_messages" USING btree ("instrument_id");--> statement-breakpoint
CREATE INDEX "assistant_messages_key_version_idx" ON "assistant_messages" USING btree ("key_version");--> statement-breakpoint
CREATE INDEX "assistant_threads_user_asked_idx" ON "assistant_threads" USING btree ("user_id","last_asked_at");--> statement-breakpoint
CREATE INDEX "assistant_threads_asked_idx" ON "assistant_threads" USING btree ("last_asked_at");--> statement-breakpoint
ALTER TABLE "ai_usage_events" ADD CONSTRAINT "ai_usage_events_message_fk" FOREIGN KEY ("assistant_message_id") REFERENCES "public"."assistant_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_events_message_idx" ON "ai_usage_events" USING btree ("assistant_message_id");--> statement-breakpoint
ALTER TABLE "ai_usage_events" ADD CONSTRAINT "ai_usage_events_purpose_check" CHECK (("ai_usage_events"."purpose" = 'recommendation' and "ai_usage_events"."assistant_message_id" is null) or ("ai_usage_events"."purpose" = 'assistant' and "ai_usage_events"."recommendation_request_id" is null));--> statement-breakpoint
CREATE TRIGGER assistant_threads_capture_audit
AFTER INSERT OR DELETE ON public.assistant_threads
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
REVOKE ALL ON TABLE public.assistant_threads, public.assistant_messages, public.assistant_message_events FROM anon, authenticated;
