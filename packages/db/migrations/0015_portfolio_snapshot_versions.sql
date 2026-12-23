ALTER TABLE "holding_snapshot_positions" DROP CONSTRAINT "holding_snapshot_positions_values_check";--> statement-breakpoint
ALTER TABLE "holding_snapshots" DROP CONSTRAINT "holding_snapshots_values_check";--> statement-breakpoint
DROP INDEX "holding_snapshots_user_goal_as_of_uidx";--> statement-breakpoint
ALTER TABLE "holding_snapshot_positions" ADD COLUMN "unit_price" numeric(28, 8) NOT NULL;--> statement-breakpoint
ALTER TABLE "holding_snapshot_positions" ADD COLUMN "price_as_of" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "holding_snapshot_positions" ADD COLUMN "price_quality" text NOT NULL;--> statement-breakpoint
ALTER TABLE "holding_snapshots" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "holding_snapshots" ADD COLUMN "deposits" numeric(20, 2) NOT NULL;--> statement-breakpoint
ALTER TABLE "holding_snapshots" ADD COLUMN "withdrawals" numeric(20, 2) NOT NULL;--> statement-breakpoint
ALTER TABLE "holding_snapshots" ADD COLUMN "price_coverage" text NOT NULL;--> statement-breakpoint
ALTER TABLE "holding_snapshots" ADD COLUMN "fingerprint" text NOT NULL;--> statement-breakpoint
ALTER TABLE "holding_snapshots" ADD CONSTRAINT "holding_snapshots_version_unique" UNIQUE NULLS NOT DISTINCT("user_id","goal_id","as_of","version");--> statement-breakpoint
ALTER TABLE "holding_snapshot_positions" ADD CONSTRAINT "holding_snapshot_positions_price_quality_check" CHECK ("holding_snapshot_positions"."price_quality" in ('valid', 'warning', 'stale', 'unavailable'));--> statement-breakpoint
ALTER TABLE "holding_snapshot_positions" ADD CONSTRAINT "holding_snapshot_positions_values_check" CHECK ("holding_snapshot_positions"."quantity" >= 0 and "holding_snapshot_positions"."average_cost" >= 0 and "holding_snapshot_positions"."unit_price" >= 0 and "holding_snapshot_positions"."cost_basis" >= 0 and "holding_snapshot_positions"."market_value" >= 0 and "holding_snapshot_positions"."income_amount" >= 0 and "holding_snapshot_positions"."fee_amount" >= 0 and "holding_snapshot_positions"."tax_amount" >= 0 and "holding_snapshot_positions"."allocation" between 0 and 1);--> statement-breakpoint
ALTER TABLE "holding_snapshots" ADD CONSTRAINT "holding_snapshots_price_coverage_check" CHECK ("holding_snapshots"."price_coverage" in ('complete', 'partial', 'none'));--> statement-breakpoint
ALTER TABLE "holding_snapshots" ADD CONSTRAINT "holding_snapshots_values_check" CHECK ("holding_snapshots"."total_cost" >= 0 and "holding_snapshots"."deposits" >= 0 and "holding_snapshots"."withdrawals" >= 0 and "holding_snapshots"."version" > 0);