ALTER TABLE "behavior_signals" ADD COLUMN "considered" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "behavior_signals" ADD COLUMN "left_out_evidence" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "behavior_signals" ADD COLUMN "formula_version" text NOT NULL;--> statement-breakpoint
ALTER TABLE "behavior_signals" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "behavior_signals" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "behavior_signals" ADD COLUMN "ended_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "behavior_signals_open_unique" ON "behavior_signals" USING btree ("user_id","signal_type") WHERE "behavior_signals"."ended_at" is null and "behavior_signals"."deleted_at" is null and "behavior_signals"."status" <> 'dismissed';--> statement-breakpoint
ALTER TABLE "behavior_signals" ADD CONSTRAINT "behavior_signals_evidence_check" CHECK (coalesce(jsonb_typeof("behavior_signals"."evidence_references") = 'array' and jsonb_typeof("behavior_signals"."left_out_evidence") = 'array', false));--> statement-breakpoint
ALTER TABLE "behavior_signals" ADD CONSTRAINT "behavior_signals_counts_check" CHECK ("behavior_signals"."considered" >= 0 and "behavior_signals"."version" >= 1);--> statement-breakpoint
ALTER TABLE "behavior_signals" ADD CONSTRAINT "behavior_signals_corrected_check" CHECK ("behavior_signals"."status" = 'active' or "behavior_signals"."corrected_at" is not null);--> statement-breakpoint
CREATE TRIGGER behavior_signals_set_updated_at
BEFORE UPDATE ON public.behavior_signals
FOR EACH ROW EXECUTE FUNCTION public.iuno_set_updated_at();
