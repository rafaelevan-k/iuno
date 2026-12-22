ALTER TABLE "instruments" ALTER COLUMN "minimum_order" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "instruments" ALTER COLUMN "lot_size" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "instruments" ALTER COLUMN "lot_size" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "instruments" ALTER COLUMN "fee_schedule" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "instruments" ALTER COLUMN "liquidity_terms" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "instruments" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "instruments" ADD COLUMN "benchmark" text;--> statement-breakpoint
ALTER TABLE "instruments" ADD COLUMN "coupon_rate" numeric(9, 4);--> statement-breakpoint
ALTER TABLE "instruments" ADD COLUMN "maturity_date" date;--> statement-breakpoint
ALTER TABLE "instruments" ADD COLUMN "rating" text;--> statement-breakpoint
ALTER TABLE "instruments" ADD COLUMN "metadata_status" text DEFAULT 'unverified' NOT NULL;--> statement-breakpoint
ALTER TABLE "instruments" ADD COLUMN "metadata_source" text;--> statement-breakpoint
ALTER TABLE "instruments" ADD COLUMN "metadata_verified_on" date;--> statement-breakpoint
ALTER TABLE "instruments" ADD COLUMN "merged_into_id" uuid;--> statement-breakpoint
ALTER TABLE "instruments" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "market_snapshots" ADD COLUMN "unit_price" numeric(28, 8);--> statement-breakpoint
ALTER TABLE "instruments" ADD CONSTRAINT "instruments_merged_into_id_instruments_id_fk" FOREIGN KEY ("merged_into_id") REFERENCES "public"."instruments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "instruments_merged_into_idx" ON "instruments" USING btree ("merged_into_id");--> statement-breakpoint
ALTER TABLE "instruments" ADD CONSTRAINT "instruments_not_merged_into_itself_check" CHECK ("instruments"."merged_into_id" <> "instruments"."id");--> statement-breakpoint
ALTER TABLE "instruments" ADD CONSTRAINT "instruments_coupon_rate_check" CHECK ("instruments"."coupon_rate" >= 0);--> statement-breakpoint
ALTER TABLE "instruments" ADD CONSTRAINT "instruments_metadata_check" CHECK ("instruments"."metadata_status" in ('complete', 'partial', 'unverified') and ("instruments"."metadata_status" = 'unverified') = ("instruments"."metadata_verified_on" is null) and ("instruments"."metadata_verified_on" is null) = ("instruments"."metadata_source" is null));--> statement-breakpoint
ALTER TABLE "market_snapshots" ADD CONSTRAINT "market_snapshots_unit_price_check" CHECK ("market_snapshots"."unit_price" > 0);