CREATE TABLE "data_fetches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"instrument_id" uuid,
	"outcome" text NOT NULL,
	"reason" text,
	"raw_payload" jsonb,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "data_fetches_outcome_check" CHECK ("data_fetches"."outcome" in ('stored', 'unchanged', 'held', 'failed')),
	CONSTRAINT "data_fetches_reason_check" CHECK (("data_fetches"."outcome" in ('held', 'failed')) = ("data_fetches"."reason" is not null))
);
--> statement-breakpoint
ALTER TABLE "data_fetches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "indicator_values" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"indicator" text NOT NULL,
	"as_of" date NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"value" numeric(9, 4) NOT NULL,
	"source" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "indicator_values" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "data_fetches" ADD CONSTRAINT "data_fetches_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "data_fetches_provider_received_idx" ON "data_fetches" USING btree ("provider","received_at");--> statement-breakpoint
CREATE INDEX "data_fetches_instrument_received_idx" ON "data_fetches" USING btree ("instrument_id","received_at");--> statement-breakpoint
CREATE UNIQUE INDEX "indicator_values_version_uidx" ON "indicator_values" USING btree ("indicator","as_of","version");--> statement-breakpoint
CREATE TRIGGER indicator_values_are_immutable
BEFORE UPDATE OR DELETE ON public.indicator_values
FOR EACH ROW EXECUTE FUNCTION public.iuno_reject_immutable_change();
--> statement-breakpoint
CREATE TRIGGER indicator_values_capture_audit
AFTER INSERT ON public.indicator_values
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
REVOKE ALL ON TABLE public.indicator_values, public.data_fetches FROM anon, authenticated;
