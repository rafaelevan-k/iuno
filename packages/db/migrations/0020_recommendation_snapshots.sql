CREATE TABLE "recommendation_snapshots" (
	"recommendation_request_id" uuid PRIMARY KEY NOT NULL,
	"version" text NOT NULL,
	"input" jsonb NOT NULL,
	"fingerprint" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recommendation_snapshots_fingerprint_check" CHECK ("recommendation_snapshots"."fingerprint" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "recommendation_snapshots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "recommendation_allocations" DROP CONSTRAINT "recommendation_allocations_values_check";--> statement-breakpoint
ALTER TABLE "recommendation_fact_links" DROP CONSTRAINT "recommendation_fact_links_context_check";--> statement-breakpoint
ALTER TABLE "recommendation_requests" DROP CONSTRAINT "recommendation_requests_horizon_check";--> statement-breakpoint
ALTER TABLE "recommendations" DROP CONSTRAINT "recommendations_data_range_check";--> statement-breakpoint
ALTER TABLE "recommendations" ALTER COLUMN "data_as_of_oldest" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "recommendations" ALTER COLUMN "data_as_of_newest" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "recommendation_allocations" ADD COLUMN "price_buffer_amount" numeric(20, 2) NOT NULL;--> statement-breakpoint
ALTER TABLE "recommendation_allocations" ADD COLUMN "unit_price" numeric(28, 8) NOT NULL;--> statement-breakpoint
ALTER TABLE "recommendation_allocations" ADD COLUMN "limited_by" text NOT NULL;--> statement-breakpoint
ALTER TABLE "recommendation_candidates" ADD COLUMN "reasons" jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "recommendation_snapshots" ADD CONSTRAINT "recommendation_snapshots_request_fk" FOREIGN KEY ("recommendation_request_id") REFERENCES "public"."recommendation_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_allocations" ADD CONSTRAINT "recommendation_allocations_values_check" CHECK ("recommendation_allocations"."amount" > 0 and "recommendation_allocations"."quantity" > 0 and "recommendation_allocations"."fee_amount" >= 0 and "recommendation_allocations"."price_buffer_amount" >= 0 and "recommendation_allocations"."unit_price" > 0 and "recommendation_allocations"."minimum_order" >= 0 and "recommendation_allocations"."lot_size" > 0);--> statement-breakpoint
ALTER TABLE "recommendation_fact_links" ADD CONSTRAINT "recommendation_fact_links_context_check" CHECK ("recommendation_fact_links"."context_type" in ('reason', 'risk', 'assumption', 'allocation', 'confidence', 'alternative', 'invalidation', 'candidate'));--> statement-breakpoint
ALTER TABLE "recommendation_requests" ADD CONSTRAINT "recommendation_requests_horizon_check" CHECK ("recommendation_requests"."horizon_months" >= 0);--> statement-breakpoint
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_data_range_check" CHECK (num_nonnulls("recommendations"."data_as_of_oldest", "recommendations"."data_as_of_newest") in (0, 2) and coalesce("recommendations"."data_as_of_newest" >= "recommendations"."data_as_of_oldest", true));--> statement-breakpoint
CREATE TRIGGER recommendation_snapshots_are_immutable
BEFORE UPDATE OR DELETE ON public.recommendation_snapshots
FOR EACH ROW EXECUTE FUNCTION public.iuno_reject_immutable_change();
--> statement-breakpoint
REVOKE ALL ON TABLE public.recommendation_snapshots FROM anon, authenticated;
