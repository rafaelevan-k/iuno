ALTER TABLE "instruments" ADD COLUMN "coupons_per_year" smallint;--> statement-breakpoint
ALTER TABLE "instruments" ADD COLUMN "face_value" numeric(28, 8);--> statement-breakpoint
CREATE UNIQUE INDEX "calculated_facts_instrument_inputs_uidx" ON "calculated_facts" USING btree ("instrument_id","fact_type","formula_version","snapshot_version") WHERE "calculated_facts"."user_id" is null and "calculated_facts"."instrument_id" is not null;--> statement-breakpoint
ALTER TABLE "instruments" ADD CONSTRAINT "instruments_coupons_per_year_check" CHECK ("instruments"."coupons_per_year" in (1, 2, 4, 12));--> statement-breakpoint
ALTER TABLE "instruments" ADD CONSTRAINT "instruments_face_value_check" CHECK ("instruments"."face_value" > 0);