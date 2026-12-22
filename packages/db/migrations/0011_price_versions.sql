DROP INDEX "market_snapshots_instrument_source_as_of_uidx";--> statement-breakpoint
ALTER TABLE "market_snapshots" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "market_snapshots_version_uidx" ON "market_snapshots" USING btree ("instrument_id","source","as_of","version");--> statement-breakpoint
CREATE INDEX "market_snapshots_instrument_as_of_idx" ON "market_snapshots" USING btree ("instrument_id","as_of");